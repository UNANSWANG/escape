import { _decorator, Button, Component, director, Director, EventKeyboard, game, Game, input, Input, instantiate, KeyCode, Label, Node, NodeEventType, Prefab, sp, Sprite, tween, Tween, Vec3, Widget } from 'cc';
import { gamePath, getRoleResourceId, imgPath, ItemPath, spinePath, UIPath } from '../manager/pathConfig';
import { uiMgr } from '../manager/UIManager';
import { UIBase } from './UIBase';
import { zoomButton } from '../extention/zoomButton';
import { pData } from '../manager/playerData';
import { configData, difficultyNames, GameEvent, SaveKey } from '../manager/configData';
import { gm, PlatType } from '../manager/gm';
import { ccStorageTools } from '../extention/storageTools';
import { TTManager } from '../sdk/plat/tt/TTManager';
import { userMgr } from '../manager/userManager';
import { WXManager } from '../sdk/plat/wx/WXManager';
import { ccTools } from '../extention/generalTools';
import { roleAnimName } from '../controller/role/roleController';
import { roleShowController } from '../controller/role/roleShowController';
import { mapConfig } from '../json/jsonMap';
import { itemConfig } from '../json/jsonItem';
import { rankConfig } from '../json/jsonRank';
import { signConfig } from '../json/jsonSign';
import { ccTimeTools } from '../extention/timeTools';
import { giftConfig, GiftType } from '../json/jsonGift';
import { getActiveGifts, grantLimitedGiftsOnMainEntry, LimitedGift, MainGiftEntry } from '../manager/limitedGifts';
import { dailyTaskMgr } from '../manager/dailyTaskManager';
const { ccclass, property } = _decorator;

@ccclass('UIMain')
export class UIMain extends UIBase {
    @property(Node)
    startBtn: Node = null;

    @property(Node)
    setBtn: Node = null;

    @property(Node)
    rankBtn: Node = null;

    @property(Node)
    revisitBtn: Node = null;

    @property(Node)
    handbookBtn: Node = null;

    @property(Node)
    signBtn: Node = null;

    @property(Node)
    storeBtn: Node = null;

    @property(Node)
    storehouseBtn: Node = null;

    @property(Node)
    roleBtn: Node = null;

    @property(Node)
    roomBtn: Node = null;

    @property(Node)
    mapBtn: Node = null;

    @property(Node)
    taskBtn: Node = null;

    @property(Node)
    gameCircleBtn: Node = null;

    @property(Node)
    roleNode: Node = null;

    @property(Node)
    showContent: Node = null;

    @property(Label)
    rankNameLab: Label = null;

    @property(Label)
    rankLab: Label = null;

    @property(Sprite)
    rankBar: Sprite = null;

    @property(Sprite)
    rankBadge: Sprite = null;

    @property(Label)
    roleNameLab: Label = null;

    @property(Node)
    roleAvatarNode: Node = null;

    @property(Sprite)
    roleAvatarImg: Sprite = null;

    @property(Node)
    topRightLayout: Node = null;

    //人物动画配置
    /**主页角色向左移动的范围 */
    roleMoveLeftRange = 250;
    /**主页角色向右移动的范围 */
    roleMoveRightRange = 200;
    /**主页角色移动速度（每秒本地坐标单位） */
    roleMoveSpeed = 60;

    private roleOrigin = new Vec3();
    private roleSkeleton: sp.Skeleton = null;
    private isRoleWalking = false;
    private isRoleResting = false;
    private roleStateRemaining = 0;
    private roleMoveDirection = -1;
    private currentRoleAnimation = '';

    /**是否展示过复访按钮 */
    isShowRevisit = false;
    /**是否已经点击开始并等待打开匹配界面 */
    private isOpeningMatch = false;
    /**开始按钮组件 */
    private startBtnComp: zoomButton = null;
    /**按礼包类型缓存主页按钮 */
    private giftButtons = new Map<number, Node>();
    private giftButtonPrefab: Prefab = null;
    /**是否正在加载礼包按钮预制体 */
    private isLoadingGiftButton = false;

    onLoad() {
        this.bindBtn();
        if (this.roleNode) this.roleOrigin.set(this.roleNode.position);
    }

    onUI_Open(entry?: MainGiftEntry): void {
        this.resetStartButton();
        this.addListener();
        this.initData();
        this.showGameCircleButton();
        this.initGift(entry);
        void uiMgr.preLoadMainPages(this);
    }

    /**检查本次获得的礼包，按发放顺序加入弹窗队列 */
    private initGift(entry?: MainGiftEntry) {
        const grantedGifts = grantLimitedGiftsOnMainEntry(entry);
        void this.refreshGiftButton();
        this.schedule(this.refreshGiftButton, 1);
        for (const gift of grantedGifts) {
            this.openGift(gift);
        }
    }

    onUI_Close(data?: any): void {
        this.hideGameCircleButton();
        uiMgr.cancelPreload(this);
        this.resetStartButton();
        this.stopRoleWalking();
        this.unscheduleAllCallbacks();
        this.removeListener();
    }

    /**初始化数据 */
    initData() {
        this.refreshRed();
        this.refreshRank();
        this.checkRevisitBtn();
        this.checkGameCircleBtn();
        this.refreshRoleAnim();
        this.refreshMapSelection();
        this.refreshShowContent();
        // 每次进入主页时，根据已有用户信息刷新头像和昵称。
        this.refreshUserProfile();
        gm.Event.emit(GameEvent.refreshPlayerMonetary);
    }

    /**按类型刷新礼包入口及倒计时 */
    private async refreshGiftButton() {
        let gifts = getActiveGifts();
        if (!this.giftButtonPrefab) {
            if (gifts.length === 0 || this.isLoadingGiftButton) {
                return;
            }
            this.isLoadingGiftButton = true;
            try {
                this.giftButtonPrefab = await uiMgr.preLoadPrefab(ItemPath.giftBtnItem);
                if (!this.isValid || !this.node.activeInHierarchy) {
                    return;
                }
                // 等待预制体期间，礼包可能已被领取或过期。
                gifts = getActiveGifts();
            } catch (error) {
                console.error('加载礼包入口失败', error);
                return;
            } finally {
                this.isLoadingGiftButton = false;
            }
        }

        // 同类型礼包共用一个按钮，倒计时取最早到期的礼包。
        const expiresByType = new Map<number, number>();
        for (const [giftId, expiresAt] of gifts) {
            const type = giftConfig.getGiftData(giftId)?.type;
            if (type == null) {
                continue;
            }
            expiresByType.set(type, Math.min(expiresAt, expiresByType.get(type) ?? expiresAt));
        }
        for (const [type, button] of this.giftButtons) {
            button.active = expiresByType.has(type);
        }
        const now = ccTimeTools.getTime();
        for (const [type, expiresAt] of expiresByType) {
            let button = this.giftButtons.get(type);
            if (!button) {
                button = instantiate(this.giftButtonPrefab);
                this.topRightLayout.addChild(button);
                button.setSiblingIndex(0);
                button.addComponent(zoomButton).onClick = () => this.clickGiftBtn(type);
                const icon = button.getChildByName('img').getComponent(Sprite);
                icon.spriteFrame = null;
                void ccTools.loadImg(icon, imgPath.giftBtn + type);
                this.giftButtons.set(type, button);
            }
            const name = type === GiftType.Starter ? '新手礼包' : '限时礼包';
            button.getChildByName('lab').getComponent(Label).string =
                name + '\n' + ccTimeTools.formatHoursMinutesSeconds(expiresAt - now);
        }
    }

    bindBtn() {
        this.startBtnComp = this.startBtn.addComponent(zoomButton);
        this.startBtnComp.onClick = this.clickStartBtn.bind(this);
        this.setBtn.addComponent(zoomButton).onClick = this.clickSetBtn.bind(this);
        this.rankBtn.addComponent(zoomButton).onClick = this.clickRankBtn.bind(this);
        this.revisitBtn.addComponent(zoomButton).onClick = this.clickRevisitBtn.bind(this);
        this.handbookBtn.addComponent(zoomButton).onClick = this.clickHandbookBtn.bind(this);
        this.signBtn.addComponent(zoomButton).onClick = this.clickSignBtn.bind(this);
        this.storeBtn.addComponent(zoomButton).onClick = this.clickStoreBtn.bind(this);
        this.storehouseBtn.addComponent(zoomButton).onClick = this.clickStorehouseBtn.bind(this);
        this.roleBtn.addComponent(zoomButton).onClick = this.clickRoleBtn.bind(this);
        this.roomBtn.addComponent(zoomButton).onClick = this.clickRoomBtn.bind(this);
        this.mapBtn.addComponent(zoomButton).onClick = this.clickMapBtn.bind(this);
        this.taskBtn.addComponent(zoomButton).onClick = this.clickTaskBtn.bind(this);
        this.roleAvatarNode?.on(Node.EventType.TOUCH_END, this.clickRoleAvatar, this);
        this.showContent?.children.forEach((showNode, slotIndex) => {
            const button = showNode.getComponent(zoomButton) || showNode.addComponent(zoomButton);
            button.onClick = this.clickShowItem.bind(this, slotIndex);
        });
    }

    /**使用当前用户信息刷新主页头像和昵称 */
    private refreshUserProfile() {
        // 微信授权异步返回时，主页组件可能已经销毁。
        if (!this.isValid) return;
        if (this.roleNameLab) {
            this.roleNameLab.string = userMgr.nickName;
        }
        if (userMgr.avatarUrl) {
            ccTools.loadUrlImg(this.roleAvatarImg, userMgr.avatarUrl);
        }
        // 没有头像链接时保留预制体中的默认头像。
    }

    /**刷新显示物品的列表 */
    private refreshShowContent() {
        this.showContent?.children.forEach((showNode, slotIndex) => {
            const itemId = pData.getShowItem(slotIndex);
            const itemData = itemId !== null ? itemConfig.getDataByItemId(itemId) : null;
            const background = showNode.getChildByName('bg');
            background?.children.forEach((stateNode) => {
                stateNode.active = stateNode.name === (itemData ? 'show' : 'normal');
            });
            const addNode = showNode.getChildByName('add');
            if (addNode) {
                addNode.active = !itemData;
            }
            const image = showNode.getChildByName('img');
            if (image) {
                image.active = !!itemData;
                const sprite = image.getComponent(Sprite);
                if (sprite) {
                    ccTools.cancelAssetLoad(sprite);
                    sprite.spriteFrame = null;
                    if (itemData) {
                        ccTools.loadImg(sprite, imgPath.item + itemId);
                    }
                }
            }
            const nameLab = showNode.getChildByName('nameLab')?.getComponent(Label);
            if (nameLab) {
                nameLab.string = itemData?.name ?? '';
            }
        });
    }

    /**添加监听 */
    addListener() {
        game.on(Game.EVENT_SHOW, this.refreshGiftButton, this);
        game.on(Game.EVENT_SHOW, this.refreshTaskRed, this);
        // 监听刷新红点事件
        gm.Event.on(GameEvent.refreshRed, this.refreshRed, this);
        gm.Event.on(GameEvent.refreshDailyTask, this.refreshTaskRed, this);
        gm.Event.on(GameEvent.refreshRoleSkin, this.refreshRoleAnim, this);
        gm.Event.on(GameEvent.refreshMapSelection, this.refreshMapSelection, this);
        gm.Event.on(GameEvent.refreshShowContent, this.refreshShowContent, this);
        gm.Event.on(GameEvent.refreshRank, this.refreshRank, this);
        gm.Event.on(GameEvent.refreshUserProfile, this.refreshUserProfile, this);
        gm.Event.on(GameEvent.uiPageChanged, this.refreshGameClubButtonVisible, this);
    }

    /**删除监听 */
    removeListener() {
        game.off(Game.EVENT_SHOW, this.refreshGiftButton, this);
        game.off(Game.EVENT_SHOW, this.refreshTaskRed, this);
        // 监听刷新红点事件
        gm.Event.off(GameEvent.refreshRed, this.refreshRed, this);
        gm.Event.off(GameEvent.refreshDailyTask, this.refreshTaskRed, this);
        gm.Event.off(GameEvent.refreshRoleSkin, this.refreshRoleAnim, this);
        gm.Event.off(GameEvent.refreshMapSelection, this.refreshMapSelection, this);
        gm.Event.off(GameEvent.refreshShowContent, this.refreshShowContent, this);
        gm.Event.off(GameEvent.refreshRank, this.refreshRank, this);
        gm.Event.off(GameEvent.refreshUserProfile, this.refreshUserProfile, this);
        gm.Event.off(GameEvent.uiPageChanged, this.refreshGameClubButtonVisible, this);
    }

    /**初始化或确认地图选择时刷新按钮；图片使用已保存的地图，无记录时默认索引 0 */
    private refreshMapSelection() {
        const [mapIdx, difficultyType] = pData.selectMapData;
        const mapData = pData.hasConfirmedMapSelection
            ? mapConfig.getMapData(mapIdx, difficultyType)
            : null;
        const mapImg = this.mapBtn.getChildByName('mapMask')?.getChildByName('img')?.getComponent(Sprite);
        if (mapImg) {
            ccTools.cancelAssetLoad(mapImg);
            mapImg.spriteFrame = null;
            ccTools.loadImg(mapImg, imgPath.showMap + (mapConfig.getDataByMapIdx(mapIdx)[0]?.mapIdx ?? 0));
        }
        const mapNameLab = this.mapBtn.getChildByName('mapNameLab')?.getComponent(Label);
        const difficultyLab = this.mapBtn.getChildByName('difficultyLab')?.getComponent(Label);
        if (mapNameLab) {
            mapNameLab.string = mapData?.name ?? '请选择地图';
        }
        if (difficultyLab) {
            difficultyLab.string = mapData ? (difficultyNames[difficultyType] ?? '') : '';
        }
    }

    /**显示当前段位名称、段内积分及晋升进度。 */
    private refreshRank() {
        this.refreshMapNew();
        const rankData = rankConfig.getRankData(pData.rank);
        const targetScore = rankData?.rankScore ?? 0;
        const isMaxRank = !!rankData && pData.rank >= rankConfig.maxRank;
        if (this.rankBadge && rankData) {
            // 徽章使用当前段位配置。
            ccTools.loadImg(this.rankBadge, imgPath.rankBadge + rankData.rankId);
        }
        if (this.rankNameLab) this.rankNameLab.string = rankConfig.getRankName(pData.rank);
        if (this.rankLab) this.rankLab.string = isMaxRank ? String(pData.rankScore) : pData.rankScore + '/' + targetScore;
        if (this.rankBar) {
            this.rankBar.fillRange = isMaxRank ? 1 : (targetScore > 0
                ? Math.max(0, Math.min(1, pData.rankScore / targetScore)) : 0);
        }
    }

    /**从场景中的初始位置开始左右往返移动。 */
    private async refreshRoleAnim() {
        this.stopRoleWalking();
        if (!this.roleNode?.isValid) return;
        this.roleSkeleton = this.roleNode.getChildByName('roleAnim')?.getComponent(sp.Skeleton)
            ?? this.roleNode.getComponent(sp.Skeleton);
        this.roleNode.setPosition(this.roleOrigin);
        this.roleMoveDirection = -1;
        this.isRoleResting = false;
        this.roleStateRemaining = 5 + Math.random() * 5;
        this.isRoleWalking = true;
        this.updateRoleFacing();
        this.playRoleAnimation(roleAnimName.move);
        const roleShow = this.roleNode.getComponent(roleShowController);
        if (roleShow) await roleShow.refreshRoleSpine();
        else if (this.roleSkeleton) await ccTools.loadSpine(this.roleSkeleton, spinePath.role + getRoleResourceId(pData.roleId));
        if (!this.isValid || !this.isRoleWalking || !this.roleNode?.activeInHierarchy) return;
        this.currentRoleAnimation = '';
        this.playRoleAnimation(this.isRoleResting ? roleAnimName.idle : roleAnimName.move);
    }

    protected update(dt: number): void {
        if (!this.isRoleWalking || !this.roleNode?.isValid) return;
        let remaining = Math.max(0, dt);
        while (remaining > 0) {
            const step = Math.min(remaining, this.roleStateRemaining);
            if (!this.isRoleResting) this.moveRole(step);
            remaining -= step;
            this.roleStateRemaining -= step;
            if (this.roleStateRemaining <= 0) {
                this.isRoleResting = !this.isRoleResting;
                this.roleStateRemaining = this.isRoleResting ? 2 : 5 + Math.random() * 5;
                this.playRoleAnimation(this.isRoleResting ? roleAnimName.idle : roleAnimName.move);
            }
        }
    }

    private moveRole(dt: number) {
        const minX = this.roleOrigin.x - Math.max(0, this.roleMoveLeftRange);
        const maxX = this.roleOrigin.x + Math.max(0, this.roleMoveRightRange);
        if (maxX <= minX) return;
        let x = this.roleNode.position.x + this.roleMoveDirection * Math.max(0, this.roleMoveSpeed) * dt;
        // 保留越过边界的移动距离，低帧率时也能连续往返。
        while (x > maxX || x < minX) {
            if (x > maxX) {
                x = maxX - (x - maxX);
                this.roleMoveDirection = -1;
            } else {
                x = minX + (minX - x);
                this.roleMoveDirection = 1;
            }
        }
        this.roleNode.setPosition(x, this.roleOrigin.y, this.roleOrigin.z);
        this.updateRoleFacing();
    }

    private updateRoleFacing() {
        // 角色原始朝向为左；翻转整个展示节点，使武器和装备一起转向。
        const scale = this.roleNode.scale;
        this.roleNode.setScale(-this.roleMoveDirection * Math.abs(scale.x), scale.y, scale.z);
    }

    private playRoleAnimation(animation: roleAnimName) {
        if (!this.roleSkeleton?.skeletonData || this.currentRoleAnimation === animation) return;
        if (!this.roleSkeleton.findAnimation(animation)) return;
        this.roleSkeleton.setAnimation(0, animation, true);
        this.currentRoleAnimation = animation;
    }

    private stopRoleWalking() {
        this.isRoleWalking = false;
        this.playRoleAnimation(roleAnimName.idle);
        this.currentRoleAnimation = '';
    }

    protected onEnable(): void {
        if (gm.platType != PlatType.wx || !this.gameCircleBtn) return;
        this.gameCircleBtn.on(NodeEventType.TRANSFORM_CHANGED, this.refreshGameClubButtonVisible, this);
        this.gameCircleBtn.on(NodeEventType.SIZE_CHANGED, this.refreshGameClubButtonVisible, this);
        this.gameCircleBtn.on(NodeEventType.ANCHOR_CHANGED, this.refreshGameClubButtonVisible, this);
        this.gameCircleBtn.on(NodeEventType.ACTIVE_IN_HIERARCHY_CHANGED, this.refreshGameClubButtonVisible, this);
        this.refreshGameClubButtonVisible();
    }

    protected onDisable(): void {
        this.gameCircleBtn?.off(NodeEventType.TRANSFORM_CHANGED, this.refreshGameClubButtonVisible, this);
        this.gameCircleBtn?.off(NodeEventType.SIZE_CHANGED, this.refreshGameClubButtonVisible, this);
        this.gameCircleBtn?.off(NodeEventType.ANCHOR_CHANGED, this.refreshGameClubButtonVisible, this);
        this.gameCircleBtn?.off(NodeEventType.ACTIVE_IN_HIERARCHY_CHANGED, this.refreshGameClubButtonVisible, this);
        this.hideGameCircleButton();
        this.stopRoleWalking();
    }

    /**刷新红点 */
    refreshRed() {
        this.refreshMapNew();
        this.refreshTaskRed();
        const red = this.handbookBtn?.getChildByName("red");
        if (red) {
            red.active = pData.hasClaimableCollectionReward();
        }
        const signRed = this.signBtn?.getChildByName("red");
        if (signRed) {
            const signDays = Math.max(0, ccStorageTools.getNumberData(SaveKey.signDays));
            const types = signConfig.getTypes();
            const type = types[Math.min(Math.floor(signDays / 7), types.length - 1)];
            signRed.active = ccStorageTools.getLimitTimeData(SaveKey.isGetSign) !== 1
                && !!signConfig.getDataByType(type)[signDays % 7];
        }
    }

    private refreshTaskRed() {
        const red = this.taskBtn?.getChildByName('red');
        if (red) red.active = dailyTaskMgr.hasClaimableReward();
    }

    /**入口汇总所有地图的 new；完成地图引导后永久隐藏手指。 */
    private refreshMapNew() {
        const hasNew = pData.hasNewMaps();
        const newNode = this.mapBtn?.getChildByName('new');
        if (newNode) newNode.active = hasNew;
        const guideFinger = this.mapBtn?.getChildByName('guideFinger');
        if (guideFinger) guideFinger.active = hasNew && ccStorageTools.getNumberData(SaveKey.mapGuide) !== 1;
    }

    /**检测复访按钮 */
    checkRevisitBtn() {
        this.revisitBtn.active = gm.platType == PlatType.tt;
        //抖音平台
        if (gm.platType == PlatType.tt && !this.isShowRevisit) {
            let isGetted = ccStorageTools.getLimitTimeData(SaveKey.isGetRevisit) == 1;
            let TTMgr = gm.API as TTManager;
            let canGet = TTMgr.checkCanGetGift();
            if (canGet && !isGetted) {
                this.isShowRevisit = true;
                this.clickRevisitBtn();
            }
        }
    }

    checkGameCircleBtn() {
        this.gameCircleBtn.active = gm.platType == PlatType.wx;
    }

    private showGameCircleButton() {
        if (gm.platType == PlatType.wx) {
            this.node.getChildByName('rightNode').getComponent(Widget).updateAlignment();
            this.refreshGameClubButtonVisible();
        }
    }

    private refreshGameClubButtonVisible() {
        if (gm.platType != PlatType.wx) return;
        if (!this.canShowGameCircleButton()) {
            this.hideGameCircleButton();
            return;
        }
        if (!director.hasEventListener(Director.EVENT_BEFORE_DRAW, this.syncGameCircleButton, this)) {
            director.once(Director.EVENT_BEFORE_DRAW, this.syncGameCircleButton, this);
        }
    }

    private canShowGameCircleButton() {
        return this.enabledInHierarchy && this.gameCircleBtn?.activeInHierarchy && uiMgr.isUIOnTop(UIPath.UIMain);
    }

    private syncGameCircleButton() {
        if (this.canShowGameCircleButton()) {
            (gm.API as WXManager)?.createGameClubButton(this.gameCircleBtn);
        }
    }

    private hideGameCircleButton() {
        director.off(Director.EVENT_BEFORE_DRAW, this.syncGameCircleButton, this);
        if (gm.platType == PlatType.wx) {
            (gm.API as WXManager)?.hideGameClubButton();
        }
    }

    /**回到主页或打开匹配页失败时恢复开始按钮 */
    private resetStartButton() {
        this.isOpeningMatch = false;
        if (this.startBtnComp) {
            this.startBtnComp.interactable = true;
        }
    }

    ///
    ///点击事件
    ///

    /**开始游戏 */
    clickStartBtn() {
        if (this.isOpeningMatch) {
            return;
        }

        const [mapIdx, difficultyType] = pData.selectMapData;
        const mapData = mapConfig.getMapData(mapIdx, difficultyType);
        if (!pData.hasConfirmedMapSelection || !mapData || !pData.isMapUnlocked(mapIdx, difficultyType)) {
            this.clickMapBtn();
            return;
        }

        this.isOpeningMatch = true;
        this.startBtnComp.interactable = false;

        if (ccStorageTools.getNumberData(SaveKey.gameGuide) !== 1) {
            pData.prepareGuideEquipment();
            gm.Event.emit(GameEvent.refreshEquipmentDisplay);
        }

        // uiMgr.startGame();
        // return;
        uiMgr.openPage(UIPath.UIMatch, mapData.gameNumber).then(() => {
            uiMgr.closePage(UIPath.UIMain);
        }).catch((error) => {
            this.resetStartButton();
            console.error('打开匹配界面失败', error);
        });
    }

    /**点击设置 */
    clickSetBtn() {
        uiMgr.openPage(UIPath.UISetting, { mode: 0 });
    }

    /**点击复访 */
    clickRevisitBtn() {
        uiMgr.openPage(UIPath.UIRevisit);
    }

    /**点击任务 */
    clickTaskBtn() {
        uiMgr.openPage(UIPath.UITask);
    }

    /**点击排行榜 */
    clickRankBtn() {
        //有昵称和授权或者h5平台才直接打开排行榜
        if ((gm.API.isAuthorize && userMgr.avatarUrl) || gm.platType == PlatType.h5) {
            uiMgr.openPage(UIPath.UIRank);
        } else {
            let getUserInfo = () => {
                let wxMgr = gm.API as WXManager;
                wxMgr.getUserProfile(() => {
                    uiMgr.openPage(UIPath.UIRank);
                }, () => {
                    uiMgr.openPage(UIPath.UIRank);
                });
            }

            if (!gm.API.isAuthorize) {
                //没有授权
                gm.API.requirePrivacyAuthorize(() => {
                    console.log("授权成功");
                    if (!userMgr.avatarUrl) {
                        getUserInfo();
                    } else {
                        uiMgr.openPage(UIPath.UIRank);
                    }
                }, () => {
                    console.log("授权失败");
                    uiMgr.openPage(UIPath.UIRank);
                });
            } else {
                //有授权但是没有昵称
                getUserInfo();
            }
        }
    }

    /**点击图鉴 */
    clickHandbookBtn() {
        uiMgr.openPage(UIPath.UIHandBook);
    }

    /**点击签到 */
    clickSignBtn() {
        uiMgr.openPage(UIPath.UISign);
    }

    /**点击指定类型的礼包入口 */
    private clickGiftBtn(type: number) {
        const gift = getActiveGifts().find(([giftId]) => giftConfig.getGiftData(giftId)?.type === type);
        if (gift) {
            this.openGift(gift);
        }
    }

    /**根据礼包类型选择页面并加入弹窗队列 */
    private openGift(gift: LimitedGift) {
        const type = giftConfig.getGiftData(gift[0])?.type;
        const page = type === GiftType.Starter ? UIPath.UINewbiePack : UIPath.UIGift;
        uiMgr.openQueuePage(page, gift);
    }

    /**点击商店 */
    clickStoreBtn() {
        uiMgr.openPage(UIPath.UIStore);
    }

    /**点击仓库 */
    clickStorehouseBtn() {
        uiMgr.openPage(UIPath.UIStorehouse);
    }

    /**点击角色 */
    clickRoleBtn() {
        uiMgr.openPage(UIPath.UIRoleStore);
    }

    /**点击收藏室 */
    clickRoomBtn() {
        uiMgr.showTips("打开收藏室");
    }

    /**点击地图 */
    async clickMapBtn() {
        // 打开后可能自动选中难度，因此按点击入口时的 new 状态判断引导。
        const shouldCompleteGuide = pData.hasNewMaps() && ccStorageTools.getNumberData(SaveKey.mapGuide) !== 1;
        try {
            await uiMgr.openPage(UIPath.UIMap);
            if (shouldCompleteGuide && uiMgr.isPageOpen(UIPath.UIMap)) {
                ccStorageTools.setData(SaveKey.mapGuide, 1);
                if (this.isValid) this.refreshMapNew();
            }
        } catch (error) {
            console.error('打开地图界面失败', error);
        }
    }

    /**点击显示物品 */
    clickShowItem(slotIndex: number) {
        uiMgr.openPage(UIPath.UIShowItem, slotIndex);
    }

    /**点击头像，先完成隐私授权，再获取微信头像和昵称。 */
    private clickRoleAvatar() {
        // 已有头像链接时直接返回，避免重复请求授权。
        if (userMgr.avatarUrl) {
            this.refreshUserProfile();
            return;
        }
        // 获取微信用户信息仅支持已初始化平台接口的微信环境。
        if (gm.platType !== PlatType.wx || !gm.API) return;
        const wxMgr = gm.API as WXManager;
        const getUserInfo = () => {
            if (!this.isValid || !this.node.activeInHierarchy) return;
            wxMgr.getUserProfile();
        };
        if (!wxMgr.isAuthorize) {
            wxMgr.requirePrivacyAuthorize(() => {
                getUserInfo();
            }, () => {
                console.log('用户未同意隐私授权');
            });
        } else {
            getUserInfo();
        }
    }
}


