import { _decorator, math, Vec2, Vec3 } from 'cc';
import { ccStorageTools } from '../extention/storageTools';
import { BossBookState, configData, GameEvent, gmConfig, MonetaryType, SaveKey, soldierCommonConfig } from './configData';
import { gm, PlatType } from './gm';
import { httpMgr } from '../sdk/network/httpManager';
import { urlConfig } from '../sdk/network/netConfig';
import { ccTimeTools } from '../extention/timeTools';
import { commonConfig } from '../json/jsonCommon';
import { itemConfig } from '../json/jsonItem';
import { equipmentConfig } from '../json/jsonEquipment';
import { getItemDataByItemId } from '../json/jsonItemData';
import { weaponsConfig } from '../json/jsonWeapons';
import { rankConfig } from '../json/jsonRank';
import { mapConfig } from '../json/jsonMap';
import { roleConfig, RoleUnlockType } from '../json/jsonRole';
import { roleLevelConfig } from '../json/jsonRoleLevel';
import { dailyTaskMgr, DailyTaskType } from './dailyTaskManager';
const { ccclass, property } = _decorator;

/**角色购买结果。 */
export enum BuyRoleResult {
    /**购买成功 */
    success = 0,
    /**已解锁，不重复扣款 */
    unlocked = 1,
    /**金币不足 */
    insufficient = 2,
    /**角色或价格配置无效 */
    invalid = 3,
}

//用户游戏内数据
@ccclass('playerData')
export class playerData {
    /**当前地图的上报编号：(地图索引 + 1) * 10 + (难度 + 1)。 */
    level = 0;
    /**当前段位，最高为段位表最后一项 */
    rank = 0;
    /**当前段位内的积分 */
    rankScore = 0;
    /**仓库数据，格式为 [[itemId, 数量], ...] */
    storehouseData: number[][] = [];
    private showItems: { [key: string]: { itemId: number } } = {};
    private unlockedCollections = new Set<number>();
    /**未记录的藏品默认未领取奖励 */
    private claimedCollectionRewards = new Set<number>();
    /**Boss 图鉴状态；未记录的 Boss 默认未解锁 */
    private bossBookStates: { [bossId: string]: BossBookState } = {};
    /**地图半宽高 */
    mapHalfSize: Vec2 = new Vec2();
    /**确认后的地图选择，格式为 [地图索引, 难度类型]；默认 [-1, -1]，点击确定时更新并保存到本地 */
    selectMapData: [number, number] = [-1, -1];
    /**本次运行是否确认过地图选择；仅存内存，重启后为 false，恢复存档不会将其设为 true */
    hasConfirmedMapSelection = false;
    /**永久解锁记录，格式为 [[地图索引, 难度], ...]，降段不移除 */
    private unlockedMaps: [number, number][] = [];
    /**已选中的地图难度，仅存本地；默认地图视为已选过 */
    private selectedMaps = new Set<string>(['0_0']);
    /**银币 */
    money = 0;
    /**金币 */
    gold = 0;
    /**当前关卡所看广告数 */
    adNum = 0;
    /**当前出战角色 id，保存到云端 */
    roleId = 0;

    /**幸运比例：角色 4 的 passiveValue 为 10 时返回 1.1，无加成时返回 1。 */
    get luckRatio(): number {
        if (this.roleId !== 4) return 1;
        const passiveValue = Number(roleLevelConfig.getRoleLevelData(4, this.getRoleLevel(4))?.passiveValue);
        return Number.isFinite(passiveValue) && passiveValue > 0 ? 1 + passiveValue / 100 : 1;
    }
    /**永久角色解锁记录，保存到云端。 */
    private unlockedRoles = new Set<number>();
    /**角色等级，按角色 id 保存；未记录的角色默认为 1 级 */
    roleLevels: { [roleId: string]: number } = {};
    /**当前皮肤id */
    skinId = 0;
    /**已解锁角色皮肤 */
    unlockedRoleSkin: { [key: string]: boolean } = {};
    /**是否开启自动瞄准 */
    isAutoAiming = true;
    /**角色默认id，角色皮肤表加载后赋值 */
    private defaultRoleId: number = null;
    /**游戏开始的时间戳 */
    gameStartTime = 0;
    /**当前关卡奖励等级，由地图表配置，每局初始化。 */
    rewardLevel = 0;
    /**装备栏默认值；近战武器和背包不能留空。 */
    private readonly defaultEquipmentIds: number[] = [-1, -1, 0, -1, -1, 100001];
    /**装备 itemId 数组[主武器（weapons），副武器（weapons），近战武器（weapons），头盔（equipment），护甲（equipment），背包（equipment）] */
    equipmentIds: number[] = this.defaultEquipmentIds.slice();
    private guideEquipmentPrepared = false;
    private isGuideLevel = false;
    /**背包内价值 */
    backpackValue = 0;
    /**背包内当前容量 */
    backpackCapacity = 0;
    /**背包内最大容量 */
    maxBackpackCapacity = 0;
    /**背包内物品，格式为 [[itemId, 数量], ...] */
    backpackItems: [number, number][] = [];
    /**最近一次失败丢失的背包物品及穿戴装备，独立于本局背包保存。 */
    lostItems: [number, number][] = [];
    /**小药品数量 */
    drugCount = 0;
    /**大药品数量 */
    drugCountBig = 0;

    levelInit() {
        pData.adNum = 0;
        this.gameStartTime = ccTimeTools.getTime();
        this.isGuideLevel = ccStorageTools.getNumberData(SaveKey.gameGuide) !== 1;

        // 按本局地图和难度初始化 NPC 属性，表内百分数转换为倍率。
        const [mapIdx, difficultyType] = this.selectMapData;
        this.level = this.isGuideLevel ? 10 : (mapIdx + 1) * 10 + (difficultyType + 1);
        const mapData = mapConfig.getMapData(mapIdx, difficultyType);
        const rewardLevel = Number(mapData?.rewardLevel);
        this.rewardLevel = Number.isInteger(rewardLevel) && rewardLevel >= 0 ? rewardLevel : 0;
        const attackPercent = Number(mapData?.npcAttackPercent);
        const attackRangePercent = Number(mapData?.npcAttackRangePercent);
        const fireRatePercent = Number(mapData?.npcFireRatePercent);
        soldierCommonConfig.npcAttackPercent = Number.isFinite(attackPercent) ? Math.max(0, attackPercent) / 100 : 0.2;
        soldierCommonConfig.npcAttackRangePercent = Number.isFinite(attackRangePercent) ? Math.max(0, attackRangePercent) / 100 : 0.8;
        soldierCommonConfig.npcFireRatePercent = Number.isFinite(fireRatePercent) ? Math.max(0, fireRatePercent) / 100 : 0.8;

        //初始化背包内最大容量
        const backpackData = equipmentConfig.getDataByItemId(this.equipmentIds[5]);
        this.maxBackpackCapacity = Math.max(0, Number(backpackData?.capacity) || 0);
        //初始化背包内物品
        this.clearBackpack();
        //初始化小药品数量
        this.drugCount = Number(commonConfig.getValue("drugCount"));
        //初始化大药品数量
        this.drugCountBig = Number(commonConfig.getValue("drugCountBig"));

        this.SDKReportLevelStart();
    }

    /**SDK关卡开始上报 */
    SDKReportLevelStart() {
        if (gm.hgSdk) {
            gm.hgSdk.track('LEVEL_ENTER', {
                enter_level_id: 0,	    //进入的关卡进度（ 0 ~ 1 之间的数值），需保留两位小数
                level_id: this.level,
            });
        }
    }

    /**SDK关卡中途退出上报 */
    SDKReportLevelExit() {
        if (gm.hgSdk) {
            gm.hgSdk.track('LEVEL_EXIT', {
                ad_cnt: pData.adNum,
                enter_level_id: 0,	    //进入的关卡进度（ 0 ~ 1 之间的数值），需保留两位小数
                level_id: this.level,
            });
        }
    }

    /**SDK关卡失败上报 */
    SDKReportLevelFail() {
        if (gm.hgSdk) {
            gm.hgSdk.track('LEVEL_LOSE', {
                ad_cnt: pData.adNum,
                enter_level_id: 0,	    //进入的关卡进度（ 0 ~ 1 之间的数值），需保留两位小数
                level_id: this.level,
            });
        }
    }

    /**SDK关卡完成上报 */
    SDKReportLevelComplete() {
        if (gm.hgSdk) {
            gm.hgSdk.track('LEVEL_PASS', {
                ad_cnt: pData.adNum,
                enter_level_id: 0,	    //进入的关卡进度（ 0 ~ 1 之间的数值），需保留两位小数
                level_id: this.level,
            });
        }
    }

    /**上报关卡给后端 */
    reportLevel(isPass, reward = 0) {
        let progress = 0;
        //已经通关进度就是100%
        if (isPass) {
            progress = 100;
        } else {
            progress = 0;
        }

        let curTime = ccTimeTools.getTime();
        let gameAllTime = curTime - this.gameStartTime;
        let levelReprotData = {
            is_pass: isPass ? 1 : 0,
            reward: isPass ? reward : 0,
            level: this.level,
            level_id: this.level,
            level_progress: progress,
            time_used: gameAllTime,
        }

        httpMgr.post(urlConfig.levelReport, levelReprotData);
    }

    /**上报当前地图通关结果及微信好友榜编号。 */
    reportLevelComplete(reward: number) {
        //上报关卡完成
        this.reportLevel(true, reward);

        //上传微信好友榜
        if (gm.platType === PlatType.wx) {
            const kvDataList = [];
            kvDataList.push({
                key: `level`,
                value: `${this.level}`
            });
            gm.API.setUserCloudStorage(kvDataList);
        }

    }

    getShowItem(slotIndex: number): number | null {
        return this.showItems[`item${slotIndex}`]?.itemId ?? null;
    }

    setShowItem(slotIndex: number, itemId: number): boolean {
        if (!Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex >= 5
            || !itemConfig.getDataByItemId(itemId)
            || !this.storehouseData.some(([storedId, num]) => storedId === itemId && num >= 1)) {
            return false;
        }
        const previousItemId = this.getShowItem(slotIndex);
        const changes = [[itemId, -1]];
        if (previousItemId !== null) {
            changes.push([previousItemId, 1]);
        }
        this.showItems[`item${slotIndex}`] = { itemId };
        ccStorageTools.batch(() => {
            this.fixStorehouseDatas(changes);
            this.saveShowItems();
        });
        return true;
    }

    removeShowItem(slotIndex: number): boolean {
        const itemId = this.getShowItem(slotIndex);
        if (itemId === null) {
            return false;
        }
        delete this.showItems[`item${slotIndex}`];
        ccStorageTools.batch(() => {
            this.fixStorehouseData(itemId, 1);
            this.saveShowItems();
        });
        return true;
    }

    private saveShowItems() {
        ccStorageTools.setData(SaveKey.showItems, this.showItems);
        gm.Event.emit(GameEvent.refreshShowContent);
    }

    /**获取仓库数据 */
    getStorehouseData(): number[][] {
        return this.storehouseData.map((itemData) => [itemData[0], itemData[1]]);
    }

    /**获取 Boss 图鉴状态，bossId 为 boss 配置的 id */
    getBossBookState(bossId: number): BossBookState {
        return this.bossBookStates[bossId] ?? BossBookState.Locked;
    }

    /**修改 Boss 图鉴状态并保存；返回是否发生修改 */
    setBossBookState(bossId: number, state: BossBookState): boolean {
        if (!Number.isInteger(bossId) || bossId < 0
            || (state !== BossBookState.Locked && state !== BossBookState.Unlocked
                && state !== BossBookState.Defeated)
            || this.getBossBookState(bossId) === state) {
            return false;
        }
        this.bossBookStates[bossId] = state;
        ccStorageTools.setData(SaveKey.bossBookStates, { ...this.bossBookStates });
        return true;
    }

    /**读取 Boss 图鉴存档，未记录或无效状态默认未解锁 */
    private initBossBookStates(data: any) {
        this.bossBookStates = {};
        if (!data || typeof data !== "object" || Array.isArray(data)) {
            return;
        }
        Object.keys(data).forEach((key) => {
            const bossId = Number(key);
            const state = data[key];
            if (Number.isInteger(bossId) && bossId >= 0
                && (state === BossBookState.Unlocked || state === BossBookState.Defeated)) {
                this.bossBookStates[bossId] = state;
            }
        });
    }

    isCollectionUnlocked(itemId: number): boolean {
        return this.unlockedCollections.has(itemId);
    }

    /**判断藏品图鉴奖励是否已领取 */
    isCollectionRewardClaimed(itemId: number): boolean {
        return this.claimedCollectionRewards.has(itemId);
    }

    /**已解锁、未领取且配置了有效金币奖励时才可领取 */
    canClaimCollectionReward(itemId: number): boolean {
        if (!Number.isInteger(itemId) || !this.isCollectionUnlocked(itemId)
            || this.isCollectionRewardClaimed(itemId)) {
            return false;
        }
        const quality = itemConfig.getCollectionBookData().find((itemData) => itemData.itemId === itemId)?.quality;
        const gold = configData.collectionBookGold[quality];
        return Number.isInteger(quality) && Number.isFinite(gold) && gold > 0;
    }

    /**领取单个藏品的图鉴金币奖励；重复领取或未解锁时返回 false */
    claimCollectionReward(itemId: number): boolean {
        if (!this.canClaimCollectionReward(itemId)) {
            return false;
        }
        const quality = itemConfig.getDataByItemId(itemId).quality;
        this.claimedCollectionRewards.add(itemId);
        ccStorageTools.batch(() => {
            ccStorageTools.setData(SaveKey.claimedCollectionRewards, Array.from(this.claimedCollectionRewards));
            this.fixGold(configData.collectionBookGold[quality]);
        });
        gm.Event.emit(GameEvent.refreshRed);
        return true;
    }

    unlockCollection(itemId: number): boolean {
        return this.unlockCollections([itemId]);
    }

    /**一次获得的藏品批量解锁，仅存在新藏品时保存并刷新一次 */
    unlockCollections(itemIds: number[]): boolean {
        const newItemIds = new Set(itemIds.filter((itemId) => Number.isInteger(itemId) && itemId >= 0
            && !this.isCollectionUnlocked(itemId)
            && Number.isFinite(itemConfig.getDataByItemId(itemId)?.quality)));
        if (newItemIds.size === 0) {
            return false;
        }
        newItemIds.forEach((itemId) => this.unlockedCollections.add(itemId));
        ccStorageTools.setData(SaveKey.unlockedCollections, Array.from(this.unlockedCollections));
        gm.Event.emit(GameEvent.refreshRed);
        return true;
    }

    unlockStorehouseCollections(): boolean {
        return this.unlockCollections(this.storehouseData.filter(([, num]) => num > 0)
            .map(([itemId]) => itemId));
    }

    hasClaimableCollectionReward(): boolean {
        return Array.from(this.unlockedCollections).some((itemId) => this.canClaimCollectionReward(itemId));
    }

    /**排序仓库数据并保存；比较结果相同时保持原有先后顺序 */
    sortStorehouseData(compareFn: (itemA: number[], itemB: number[]) => number) {
        if (typeof compareFn !== "function" || this.storehouseData.length < 2) {
            return;
        }

        this.storehouseData = this.storehouseData
            .map((itemData, index) => ({ itemData, index }))
            .sort((dataA, dataB) => compareFn(dataA.itemData, dataB.itemData) || dataA.index - dataB.index)
            .map((data) => data.itemData);
        this.saveStorehouseData();
    }

    /**增减单个仓库物品数量 */
    fixStorehouseData(itemId: number, num: number) {
        this.fixStorehouseDatas([[itemId, num]]);
    }

    /**批量增减仓库物品数量，全部修改完成后只存储一次 */
    fixStorehouseDatas(data: number[][]) {
        if (!Array.isArray(data) || data.length === 0) {
            return;
        }

        let isChanged = false;
        const acquiredItemIds: number[] = [];
        for (const itemData of data) {
            if (!Array.isArray(itemData) || itemData.length < 2) {
                continue;
            }
            if (this.updateStorehouseData(itemData[0], itemData[1])) {
                isChanged = true;
                if (itemData[1] > 0) {
                    acquiredItemIds.push(itemData[0]);
                }
            }
        }

        if (isChanged) {
            ccStorageTools.batch(() => {
                this.saveStorehouseData();
                this.unlockCollections(acquiredItemIds);
            });
        }
    }

    applyRewards(rewards: number[][]) {
        ccStorageTools.batch(() => {
            const storehouseRewards: number[][] = [];
            for (const [itemId, num] of rewards) {
                if (itemId === 200001) {
                    this.fixMoney(num);
                } else if (itemId === 200002) {
                    this.fixGold(num);
                } else if (!dailyTaskMgr.addProp(itemId, num)) {
                    storehouseRewards.push([itemId, num]);
                }
            }
            this.fixStorehouseDatas(storehouseRewards);
        });
    }

    /** 撤离成功时将背包物品批量转入仓库，并清空本局背包数据。 */
    moveBackpackItemsToStorehouse() {
        this.fixStorehouseDatas(this.backpackItems);
        this.clearBackpack();
    }

    /**失败时保存背包及非默认穿戴装备，合并同类物品，并将装备栏恢复为默认状态。 */
    saveLostItems() {
        const retainedPrimaryWeapon = this.isGuideLevel && this.equipmentIds[0] === 2 ? 2 : -1;
        const items = new Map<number, number>();
        for (const [itemId, num] of this.backpackItems) {
            if (!Number.isInteger(itemId) || itemId < 0 || itemId > 300000
                || !Number.isInteger(num) || num <= 0) continue;
            items.set(itemId, (items.get(itemId) || 0) + num);
        }
        for (let slotIndex = 0; slotIndex < this.equipmentIds.length; slotIndex++) {
            const equipmentId = this.equipmentIds[slotIndex];
            if (slotIndex === 0 && retainedPrimaryWeapon >= 0) continue;
            // 默认装备会在结算后保留，不计入丢失清单。
            if (equipmentId < 0 || equipmentId === this.getDefaultEquipmentId(slotIndex)) continue;
            // 前三个槽位从武器表查 itemId，后三个槽位从装备表查 itemId。
            const equipmentData = slotIndex < 3
                ? weaponsConfig.getDataByItemId(equipmentId)
                : equipmentConfig.getDataByItemId(equipmentId);
            if (!equipmentData) {
                console.warn(`未找到穿戴装备配置，slotIndex: ${slotIndex}, id: ${equipmentId}`);
                continue;
            }
            const itemId = equipmentData.itemId;
            items.set(itemId, (items.get(itemId) || 0) + 1);
        }
        this.lostItems = Array.from(items.entries());
        this.equipmentIds = this.defaultEquipmentIds.slice();
        this.equipmentIds[0] = retainedPrimaryWeapon;
        ccStorageTools.batch(() => {
            ccStorageTools.setData(SaveKey.lostItems, this.lostItems);
            this.saveEquipmentIds();
        });
    }

    recoverLostItems(): boolean {
        if (this.lostItems.length === 0) return false;
        ccStorageTools.batch(() => {
            this.fixStorehouseDatas(this.lostItems);
            this.lostItems = [];
            ccStorageTools.setData(SaveKey.lostItems, this.lostItems);
        });
        return true;
    }

    /**丢失物品的原始价值总和；金币装备和武器统一换算为银币。 */
    getLostItemsValue(): number {
        return this.lostItems.reduce((total, [itemId, num]) => {
            const itemData = getItemDataByItemId(itemId);
            if (!itemData) return total;
            const value = Math.max(0, Number(itemData.value) || 0);
            const isGold = itemId <= 200000 && 'currencyType' in itemData
                && itemData.currencyType === MonetaryType.gold;
            return total + value * num * (isGold ? commonConfig.getValueNumber("goldToMoney") : 1);
        }, 0);
    }

    clearBackpack() {
        this.backpackItems = [];
        this.backpackValue = 0;
        this.backpackCapacity = 0;
    }

    private updateStorehouseData(itemId: number, num: number): boolean {
        if (!Number.isInteger(itemId) || itemId < 0 || !Number.isInteger(num) || num === 0) {
            return false;
        }

        const itemIndex = this.storehouseData.findIndex((itemData) => itemData[0] === itemId);
        const currentNum = itemIndex >= 0 ? this.storehouseData[itemIndex][1] : 0;
        const targetNum = Math.max(0, currentNum + num);
        if (targetNum === currentNum) {
            return false;
        }

        if (targetNum === 0) {
            this.storehouseData.splice(itemIndex, 1);
        } else if (itemIndex >= 0) {
            this.storehouseData[itemIndex][1] = targetNum;
        } else {
            this.storehouseData.push([itemId, targetNum]);
        }
        return true;
    }

    private saveStorehouseData() {
        ccStorageTools.setData(SaveKey.storehouse, this.storehouseData);
    }

    /**使用 itemId 修改单个装备槽并保存；近战武器和背包为空时自动恢复默认装备。 */
    setEquipmentId(slotIndex: number, equipmentId: number): boolean {
        if (!Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex >= this.defaultEquipmentIds.length) {
            return false;
        }
        if (!Number.isInteger(equipmentId) || equipmentId < -1) {
            return false;
        }

        const equipmentIds = this.equipmentIds.slice();
        equipmentIds[slotIndex] = equipmentId;
        const normalizedEquipmentIds = this.normalizeEquipmentIds(equipmentIds);
        const isChanged = normalizedEquipmentIds.length !== this.equipmentIds.length
            || normalizedEquipmentIds.some((normalizedId, index) => normalizedId !== this.equipmentIds[index]);
        if (!isChanged) {
            return false;
        }

        this.equipmentIds = normalizedEquipmentIds;
        this.saveEquipmentIds();
        return true;
    }

    /**重置云端引导进度，下一次开局重新准备新手角色和装备。 */
    resetGameGuide() {
        ccStorageTools.setData(SaveKey.gameGuide, 0);
        this.guideEquipmentPrepared = false;
    }

    /**新手关固定使用 roleId 0 和新手装备，原有非默认装备退回仓库。 */
    prepareGuideEquipment() {
        if (this.guideEquipmentPrepared) return;
        const storehouseChanges: number[][] = [];
        for (let slotIndex = 0; slotIndex < this.equipmentIds.length; slotIndex++) {
            const itemId = this.equipmentIds[slotIndex];
            if (itemId >= 0 && itemId !== this.getDefaultEquipmentId(slotIndex)) {
                storehouseChanges.push([itemId, 1]);
            }
        }
        ccStorageTools.batch(() => {
            const roleChanged = this.roleId !== 0;
            this.roleId = 0;
            ccStorageTools.setData(SaveKey.roleId, this.roleId);
            this.equipmentIds = this.defaultEquipmentIds.slice();
            this.equipmentIds[0] = 2;
            this.fixStorehouseDatas(storehouseChanges);
            this.saveEquipmentIds();
            if (roleChanged) gm.Event.emit(GameEvent.refreshRoleSkin);
        });
        this.guideEquipmentPrepared = true;
    }

    /**卸下指定槽位的装备，并恢复该槽位的默认装备。 */
    removeEquipment(slotIndex: number): boolean {
        return this.setEquipmentId(slotIndex, this.defaultEquipmentIds[slotIndex]);
    }

    /**获取指定装备槽位的默认装备 itemId。 */
    getDefaultEquipmentId(slotIndex: number): number {
        if (!Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex >= this.defaultEquipmentIds.length) {
            return -1;
        }
        return this.defaultEquipmentIds[slotIndex];
    }

    /**按 itemId 读取装备存档，并补齐默认装备。 */
    private initEquipmentIds(data: any) {
        this.equipmentIds = this.normalizeEquipmentIds(data);
        const isNormalizedData = Array.isArray(data)
            && data.length === this.equipmentIds.length
            && data.every((equipmentId, index) => equipmentId === this.equipmentIds[index]);
        if (!isNormalizedData) {
            this.saveEquipmentIds();
        }
    }

    /**保证装备栏固定为六格，并处理不可为空的默认装备。 */
    private normalizeEquipmentIds(data: any): number[] {
        const equipmentIds = this.defaultEquipmentIds.slice();
        if (Array.isArray(data)) {
            for (let index = 0; index < equipmentIds.length; index++) {
                const equipmentId = data[index];
                if (Number.isInteger(equipmentId) && equipmentId >= -1) {
                    equipmentIds[index] = equipmentId;
                }
            }
        }

        if (equipmentIds[2] < 0) {
            equipmentIds[2] = this.defaultEquipmentIds[2];
        }
        if (equipmentIds[5] < 0) {
            equipmentIds[5] = this.defaultEquipmentIds[5];
        }
        return equipmentIds;
    }

    private saveEquipmentIds() {
        ccStorageTools.setData(SaveKey.equipmentIds, this.equipmentIds.slice());
        gm.Event.emit(GameEvent.refreshEquipmentDisplay);
    }

    private initStorehouseData(data: any) {
        this.storehouseData = [];
        if (!Array.isArray(data)) {
            return;
        }

        for (const itemData of data) {
            if (Array.isArray(itemData) && itemData.length >= 2) {
                this.updateStorehouseData(itemData[0], itemData[1]);
            }
        }
        this.unlockStorehouseCollections();
    }

    /**获取带等级道具的存储键 */
    /**预览积分结算；最低段位不扣分，其余段位先保底到 0，0 分再次扣分才降段。 */
    getRankScoreResult(score: number): { rank: number; rankScore: number; actualChange: number } {
        let rank = this.rank;
        let rankScore = this.rankScore;
        if (!Number.isFinite(score)) return { rank, rankScore, actualChange: 0 };
        const change = Math.trunc(score);
        let actualChange = 0;
        if (change < 0) {
            if (rank > 0) {
                if (rankScore > 0) {
                    rankScore = Math.max(0, rankScore + change);
                    actualChange = rankScore - this.rankScore;
                } else {
                    const lowerRankScore = rankConfig.getRankData(rank - 1)?.rankScore;
                    if (Number.isFinite(lowerRankScore) && lowerRankScore > 0) {
                        rank--;
                        // 下一段位也有 0 分保护，一次结算最多下降一个段位。
                        rankScore = Math.max(0, lowerRankScore + change);
                        actualChange = rankScore - lowerRankScore;
                    }
                }
            }
        } else {
            rankScore += change;
            actualChange = change;
            let targetScore = rankConfig.getRankData(rank)?.rankScore;
            while (rank < rankConfig.maxRank && Number.isFinite(targetScore) && targetScore > 0 && rankScore >= targetScore) {
                rankScore -= targetScore;
                rank++;
                targetScore = rankConfig.getRankData(rank)?.rankScore;
            }
        }
        return { rank, rankScore, actualChange };
    }

    /**检查当前段位可解锁的地图难度，只追加记录，不因降段重新上锁。 */
    checkMapUnlocks(): void {
        if (!mapConfig.tableData) return;
        let changed = false;
        for (const row of mapConfig.tableData ?? []) {
            if (!Number.isInteger(row.mapIdx) || row.mapIdx < 0
                || !Number.isInteger(row.difficultyType) || row.difficultyType < 0) continue;
            if (this.isMapUnlocked(row.mapIdx, row.difficultyType)) continue;
            if (!Number.isInteger(row.unlockRank) || row.unlockRank < 0
                || this.rank < row.unlockRank) continue;
            this.unlockedMaps.push([row.mapIdx, row.difficultyType]);
            changed = true;
        }
        if (changed) {
            ccStorageTools.setData(SaveKey.unlockedMaps, this.unlockedMaps.map(([mapIdx, difficultyType]) => [mapIdx, difficultyType]));
        }
    }

    /**按地图索引和难度查询永久解锁记录，不受当前段位下降影响。 */
    isMapUnlocked(mapIdx: number, difficultyType: number): boolean {
        return this.unlockedMaps.some(([index, difficulty]) => index === mapIdx && difficulty === difficultyType);
    }

    /**只有配置存在、已解锁且未选过的地图难度才显示 new。 */
    isMapNew(mapIdx: number, difficultyType: number): boolean {
        return !!mapConfig.getMapData(mapIdx, difficultyType)
            && this.isMapUnlocked(mapIdx, difficultyType)
            && !this.selectedMaps.has(mapIdx + '_' + difficultyType);
    }

    /**查询指定地图或全部地图是否存在 new，不包含尚未配置的地图。 */
    hasNewMaps(mapIdx?: number): boolean {
        const rows = mapIdx === undefined ? mapConfig.tableData : mapConfig.getDataByMapIdx(mapIdx);
        return (rows ?? []).some(row => this.isMapNew(row.mapIdx, row.difficultyType));
    }

    /**选中已解锁的难度即记录，不依赖确定按钮。 */
    markMapSelected(mapIdx: number, difficultyType: number): void {
        if (!this.isMapNew(mapIdx, difficultyType)) return;
        this.selectedMaps.add(mapIdx + '_' + difficultyType);
        ccStorageTools.setData(SaveKey.selectedMaps, Array.from(this.selectedMaps));
        gm.Event.emit(GameEvent.refreshRed);
    }

    resetRank(): void {
        this.rank = 0;
        this.rankScore = 0;
        this.unlockedMaps = [];
        this.selectMapData = [0, 0];
        this.hasConfirmedMapSelection = true;
        this.selectedMaps = new Set<string>(['0_0']);
        ccStorageTools.batch(() => {
            ccStorageTools.setDatas([
                [SaveKey.rank, this.rank],
                [SaveKey.rankScore, this.rankScore],
                [SaveKey.unlockedMaps, []],
                [SaveKey.selectMapData, this.selectMapData.slice()],
                [SaveKey.selectedMaps, Array.from(this.selectedMaps)],
                [SaveKey.mapGuide, 0],
            ]);
            this.checkMapUnlocks();
        });
        gm.Event.emit(GameEvent.resetMapSelection);
        gm.Event.emit(GameEvent.refreshMapSelection);
        gm.Event.emit(GameEvent.refreshRank);
        gm.Event.emit(GameEvent.refreshRed);
    }

    /**修改段位积分并保存，结算后同步刷新段位显示。 */
    fixRankScore(score: number): number {
        if (!Number.isFinite(score)) return 0;
        const result = this.getRankScoreResult(score);
        const previousRank = this.rank;
        this.rank = result.rank;
        this.rankScore = result.rankScore;
        ccStorageTools.setDatas([
            [SaveKey.rank, this.rank],
            [SaveKey.rankScore, this.rankScore],
        ]);
        if (this.rank > previousRank) {
            this.checkMapUnlocks();
            this.checkRoleRankUnlocks();
        }
        gm.Event.emit(GameEvent.refreshRank);
        return result.actualChange;
    }

    /**修改银币*/
    fixMoney(money: number) {
        const previousMoney = this.money;
        this.money += money;
        if (this.money < 0) {
            this.money = 0;
        }
        ccStorageTools.setData(SaveKey.money, this.money);
        if (money > 0) {
            dailyTaskMgr.addProgress(DailyTaskType.earnSilver, this.money - previousMoney);
        } else if (money < 0) {
            dailyTaskMgr.addProgress(DailyTaskType.spendSilver, previousMoney - this.money);
        }
        gm.Event.emit(GameEvent.refreshPlayerMonetary);
    }

    /**按 Boss 编号累计每日金币掉落，dropGoldNum 为本次配置数量；返回实际获得数量。 */
    grantBossDropGold(bossId: number, dailyLimit: number, dropGoldNum: number): number {
        if (!Number.isInteger(bossId) || bossId < 0
            || !Number.isFinite(dailyLimit) || !Number.isFinite(dropGoldNum)) return 0;
        const limit = Math.max(0, Math.floor(dailyLimit));
        const key = 'bossDropGold_' + bossId;
        const saved = Number(ccStorageTools.getLimitTimeData(key));
        const dropped = Number.isFinite(saved) ? Math.max(0, Math.floor(saved)) : 0;
        const gold = Math.min(Math.max(0, Math.floor(dropGoldNum)), Math.max(0, limit - dropped));
        if (gold <= 0) return 0;
        ccStorageTools.batch(() => {
            ccStorageTools.setLimitTimeData(key, dropped + gold);
            this.fixGold(gold);
        });
        return gold;
    }

    /**修改金币*/
    fixGold(gold: number) {
        const previousGold = this.gold;
        this.gold += gold;
        if (this.gold < 0) {
            this.gold = 0;
        }
        ccStorageTools.setData(SaveKey.gold, this.gold);
        if (gold < 0) dailyTaskMgr.addProgress(DailyTaskType.spendGold, previousGold - this.gold);
        gm.Event.emit(GameEvent.refreshPlayerMonetary);
    }

    /**初始化当前穿戴皮肤 */
    initRoleData(defaultRoleId: number) {
        this.defaultRoleId = defaultRoleId;
        this.unlockedRoles = new Set(Array.from(this.unlockedRoles)
            .filter(id => !!roleConfig.getRoleDataById(id)));
        this.unlockedRoles.add(defaultRoleId);
        ccStorageTools.batch(() => {
            this.checkRoleRankUnlocks();
            if (!this.isRoleUnlocked(this.roleId)) this.roleId = defaultRoleId;
            ccStorageTools.setDatas([
                [SaveKey.unlockedRoles, Array.from(this.unlockedRoles)],
                [SaveKey.roleId, this.roleId],
            ]);
        });
    }

    /**设置当前穿戴皮肤 */
    setSkinId(skinId: number) {
        let isChanged = this.skinId != skinId;
        this.skinId = skinId;
        if (isChanged) {
            gm.Event.emit(GameEvent.refreshRoleSkin);
        }
    }

    /**设置当前出战角色并保存到云端 */
    setRoleId(roleId: number) {
        if (!this.isRoleUnlocked(roleId)) return;
        const isChanged = this.roleId !== roleId;
        this.roleId = roleId;
        ccStorageTools.setData(SaveKey.roleId, this.roleId);
        if (isChanged) gm.Event.emit(GameEvent.refreshRoleSkin);
    }

    /**默认角色始终解锁，其他角色必须有云端解锁记录。 */
    isRoleUnlocked(roleId: number): boolean {
        if (!Number.isInteger(roleId) || !roleConfig.getRoleDataById(roleId)) return false;
        return roleId === (this.defaultRoleId ?? roleConfig.defaultRoleId) || this.unlockedRoles.has(roleId);
    }

    unlockRole(roleId: number): boolean {
        if (!Number.isInteger(roleId) || !roleConfig.getRoleDataById(roleId)) return false;
        if (!this.isRoleUnlocked(roleId)) {
            this.unlockedRoles.add(roleId);
            ccStorageTools.setData(SaveKey.unlockedRoles, Array.from(this.unlockedRoles));
        }
        return true;
    }

    checkRoleRankUnlocks(): void {
        let changed = false;
        for (const role of roleConfig.roleAllData ?? []) {
            if (role.unLockType !== RoleUnlockType.rank || role.isUnlock === 1
                || !Number.isInteger(role.roleId) || role.roleId < 0 || this.unlockedRoles.has(role.roleId)
                || !Number.isInteger(role.unlockValue) || role.unlockValue < 0 || this.rank < role.unlockValue) continue;
            this.unlockedRoles.add(role.roleId);
            changed = true;
        }
        if (changed) ccStorageTools.setData(SaveKey.unlockedRoles, Array.from(this.unlockedRoles));
    }

    /**按角色表价格购买，返回购买结果枚举。 */
    buyRole(roleId: number): BuyRoleResult {
        const role = roleConfig.getRoleDataById(roleId);
        if (!role || role.unLockType !== RoleUnlockType.gold) return BuyRoleResult.invalid;
        if (this.isRoleUnlocked(roleId)) return BuyRoleResult.unlocked;
        const price = Number(role.unlockValue);
        if (!Number.isSafeInteger(price) || price < 0) return BuyRoleResult.invalid;
        if (this.gold < price) return BuyRoleResult.insufficient;
        ccStorageTools.batch(() => {
            this.unlockRole(roleId);
            this.fixGold(-price);
        });
        return BuyRoleResult.success;
    }

    /**获取角色等级，未记录或无效时默认为 1 级 */
    getRoleLevel(roleId: number): number {
        const level = Number(this.roleLevels[roleId]);
        return Number.isInteger(level) && level > 0 ? level : 1;
    }

    /**设置角色等级并保存到云端 */
    setRoleLevel(roleId: number, level: number) {
        if (!Number.isInteger(roleId) || roleId < 0 || !Number.isInteger(level) || level < 1) {
            return;
        }
        this.roleLevels[roleId] = level;
        ccStorageTools.setData(SaveKey.roleLevels, { ...this.roleLevels });
    }

    /**判断角色皮肤是否已解锁 */
    isSkinUnlocked(skinId: number) {
        return !!this.unlockedRoleSkin[skinId + ""];
    }

    /**设置全皮肤拥有 */
    getAllSkin() {
        //TODO 等待加入皮肤表后，再设置全皮肤拥有
        // for (let i = 0; i < ; i++) {
        //     this.unlockedRoleSkin[i + ""] = true;
        // }
    }

    /**初始化存储数据 */
    initData() {
        dailyTaskMgr.initData();
        const rank = ccStorageTools.getNumberData(SaveKey.rank);
        const rankScore = ccStorageTools.getNumberData(SaveKey.rankScore);
        this.rank = Number.isSafeInteger(rank) && rank >= 0 ? rank : 0;
        this.rankScore = Number.isSafeInteger(rankScore) && rankScore >= 0 ? rankScore : 0;
        ccStorageTools.setDatas([
            [SaveKey.rank, this.rank],
            [SaveKey.rankScore, this.rankScore],
        ]);
        const showItems = ccStorageTools.getData(SaveKey.showItems);
        this.showItems = {};
        if (showItems && typeof showItems === 'object' && !Array.isArray(showItems)) {
            for (let slotIndex = 0; slotIndex < 5; slotIndex++) {
                const itemId = showItems[`item${slotIndex}`]?.itemId;
                if (Number.isInteger(itemId) && itemId >= 0) {
                    this.showItems[`item${slotIndex}`] = { itemId };
                }
            }
        }
        const selectedMaps = ccStorageTools.getData(SaveKey.selectedMaps);
        this.selectedMaps = new Set<string>(['0_0']);
        if (Array.isArray(selectedMaps)) {
            for (const key of selectedMaps) {
                if (typeof key === 'string' && /^\d+_\d+$/.test(key)) this.selectedMaps.add(key);
            }
        }
        ccStorageTools.setData(SaveKey.selectedMaps, Array.from(this.selectedMaps));
        const selectMapData = ccStorageTools.getData(SaveKey.selectMapData);
        const unlockedMaps = ccStorageTools.getData(SaveKey.unlockedMaps);
        this.unlockedMaps = [];
        if (Array.isArray(unlockedMaps)) {
            for (const entry of unlockedMaps) {
                if (Array.isArray(entry) && entry.length === 2
                    && entry.every((value) => Number.isInteger(value) && value >= 0)
                    && !this.isMapUnlocked(entry[0], entry[1])) {
                    this.unlockedMaps.push([entry[0], entry[1]]);
                }
            }
        }
        this.selectMapData = Array.isArray(selectMapData) && selectMapData.length === 2
            && selectMapData.every((value) => Number.isInteger(value) && value >= 0)
            ? [selectMapData[0], selectMapData[1]] : [-1, -1];
        this.initBossBookStates(ccStorageTools.getData(SaveKey.bossBookStates));
        const claimedCollectionRewards = ccStorageTools.getData(SaveKey.claimedCollectionRewards);
        this.claimedCollectionRewards = new Set<number>(Array.isArray(claimedCollectionRewards)
            ? claimedCollectionRewards.filter((itemId) => Number.isInteger(itemId) && itemId >= 0)
            : []);
        const roleId = ccStorageTools.getNumberData(SaveKey.roleId);
        const unlockedRoles = ccStorageTools.getData(SaveKey.unlockedRoles);
        this.unlockedRoles = new Set<number>(Array.isArray(unlockedRoles)
            ? unlockedRoles.filter(id => Number.isInteger(id) && id >= 0) : []);
        this.roleId = Number.isInteger(roleId) && roleId >= 0 ? roleId : 0;
        // 首次启动时角色表尚未加载，由角色表的 initRoleData 完成校验与保存。
        if (this.defaultRoleId !== null) this.initRoleData(this.defaultRoleId);
        const roleLevels = ccStorageTools.getData(SaveKey.roleLevels);
        this.roleLevels = {};
        if (roleLevels && typeof roleLevels === "object" && !Array.isArray(roleLevels)) {
            Object.keys(roleLevels).forEach((roleId) => {
                const level = Number(roleLevels[roleId]);
                if (Number.isInteger(Number(roleId)) && Number(roleId) >= 0 && Number.isInteger(level) && level > 0) {
                    this.roleLevels[roleId] = level;
                }
            });
        }
        const unlockedCollections = ccStorageTools.getData(SaveKey.unlockedCollections);
        this.unlockedCollections = new Set<number>(Array.isArray(unlockedCollections)
            ? unlockedCollections.filter((itemId) => Number.isInteger(itemId) && itemId >= 0)
            : []);
        const lostItems = ccStorageTools.getData(SaveKey.lostItems);
        this.lostItems = Array.isArray(lostItems) ? lostItems
            .filter((item) => Array.isArray(item) && Number.isInteger(item[0])
                && item[0] >= 0 && item[0] <= 300000 && Number.isInteger(item[1]) && item[1] > 0)
            .map((item): [number, number] => [item[0], item[1]]) : [];
        this.initStorehouseData(ccStorageTools.getData(SaveKey.storehouse));
        this.initEquipmentIds(ccStorageTools.getData(SaveKey.equipmentIds));
        this.money = Math.max(0, ccStorageTools.getNumberData(SaveKey.money));
        this.gold = Math.max(0, ccStorageTools.getNumberData(SaveKey.gold));
        gmConfig.isFreeAd = ccStorageTools.getNumberData(SaveKey.isFreeAd) == 1;
        const autoAimingData = ccStorageTools.getData(SaveKey.isAutoAiming);
        // 未设置时默认开启自动瞄准。
        this.isAutoAiming = autoAimingData === null ? true : Number(autoAimingData) === 1;
    }

    /**设置自动瞄准状态并持久化到本地存储 */
    setAutoAiming(isAutoAiming: boolean) {
        this.isAutoAiming = isAutoAiming;
        ccStorageTools.setData(SaveKey.isAutoAiming, isAutoAiming ? 1 : 0);
    }
}

export let pData = new playerData();
