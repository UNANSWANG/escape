import { audioMgr } from '../manager/audioManager';
import { _decorator, Node, Prefab, Label, Sprite, instantiate, sp } from 'cc';
import { UIBase } from './UIBase';
import { audioPath, getRoleResourceId, imgPath, ItemPath, UIPath } from '../manager/pathConfig';
import { uiMgr } from '../manager/UIManager';
import { zoomButton } from '../extention/zoomButton';
import { ccTools } from '../extention/generalTools';
import { JsonRoleData, roleConfig, RoleUnlockType } from '../json/jsonRole';
import { rankConfig } from '../json/jsonRank';
import { roleAvatarItemController } from '../controller/roleAvatarItemController';
import { showItemController } from '../controller/showItemController';
import { BuyRoleResult, pData } from '../manager/playerData';
import { ccStorageTools } from '../extention/storageTools';
import { roleLevelConfig, JsonRoleLevelData } from '../json/jsonRoleLevel';
import { getItemDataByItemId } from '../json/jsonItemData';
import { roleShowController } from '../controller/role/roleShowController';
const { ccclass, property } = _decorator;

@ccclass('UIRoleStore')
export class UIRoleStore extends UIBase {
    @property(Node)
    closeBtn: Node;

    @property(Node)
    tabContent: Node;

    @property(Prefab)
    tabPrefab: Prefab;

    @property(Node)
    roleAvatarContent: Node;

    @property(Node)
    leftBtn: Node;

    @property(Node)
    rightBtn: Node;

    @property([Node])
    tabList: Node[] = [];

    @property([Node])
    pageList: Node[] = [];

    @property(Node)
    upgradeBtn: Node;

    @property(Node)
    useBtn: Node;

    @property(Node)
    buyBtn: Node;

    @property(Node)
    upgradeAnim: Node;

    @property(Node)
    battleLab: Node;

    @property(Node)
    descLab: Node;

    /**页签名称，与角色类型一一对应 */
    private tabNames: string[] = ["全部", "突击", "治疗", "肉盾", "功能"];
    /**-1 表示全部，其余对应角色表的 type */
    private tabTypes: number[] = [-1, 0, 1, 2, 3];
    private selectedRoleType = -1;
    private selectedPageIndex = 0;
    private tabsInitialized = false;
    private selectedRole: JsonRoleData | null = null;
    private roleAvatarItems: roleAvatarItemController[] = [];
    private roleAvatarPrefab: Prefab | null = null;
    private roleAvatarPrefabLoad: Promise<Prefab> | null = null;
    private roleAvatarRefreshId = 0;
    private showItemPrefab: Prefab | null = null;
    private showItemPrefabLoad: Promise<Prefab> | null = null;
    private roleShow: roleShowController = null;

    protected onLoad(): void {
        this.hideUpgradeAnim();
        this.roleShow = this.getComponentInChildren(roleShowController);
        this.roleShow?.setShowEquipment(false);
        this.bindBtn();
    }

    onUI_Open(preferredRoleId?: number) {
        this.hideUpgradeAnim();
        this.initData(preferredRoleId);
    }

    initData(preferredRoleId?: number) {
        if (!this.tabsInitialized) {
            this.initTabs();
            this.tabsInitialized = true;
        }
        this.clickTabBtn(-1, preferredRoleId);
    }

    private initTabs() {
        ccTools.destroyAllChild(this.tabContent);
        this.tabTypes.forEach((roleType, index) => {
            const tabNode = instantiate(this.tabPrefab);
            this.tabContent.addChild(tabNode);
            const nameLab = tabNode.getChildByPath("layout/lab")?.getComponent(Label);
            if (nameLab) {
                nameLab.string = this.tabNames[index];
            }
            const icon = tabNode.getChildByPath("layout/img")?.getComponent(Sprite);
            if (icon) {
                ccTools.loadImg(icon, imgPath.roleType + (roleType === -1 ? "all" : roleType));
            }
            const button = tabNode.getComponent(zoomButton) ?? tabNode.addComponent(zoomButton);
            button.onClick = this.clickTabBtn.bind(this, roleType);
        });
    }

    /**刷新当前类型的角色头像，优先选择指定角色或当前出战角色 */
    private async refreshRoleAvatars(preferredRoleId?: number) {
        const refreshId = ++this.roleAvatarRefreshId;
        this.selectedRole = null;
        this.refreshUseButton();
        if (this.upgradeBtn) this.upgradeBtn.active = false;
        this.roleAvatarItems = [];
        this.clickPageTab(this.selectedPageIndex);
        this.refreshRoleSwitchButtons();
        ccTools.destroyAllChild(this.roleAvatarContent);
        const roles = (roleConfig.roleAllData ?? []).filter((role) =>
            role.isUnlock !== 1 && !(role.unLockType === RoleUnlockType.gold && role.unlockValue === 1) &&
            (this.selectedRoleType === -1 || role.type === this.selectedRoleType));
        if (roles.length === 0) {
            if (this.roleShow) this.roleShow.node.active = false;
            return;
        }

        if (!this.roleAvatarPrefab) {
            if (!this.roleAvatarPrefabLoad) {
                this.roleAvatarPrefabLoad = uiMgr.preLoadPrefab(ItemPath.roleAvatarItem);
            }
            try {
                this.roleAvatarPrefab = await this.roleAvatarPrefabLoad;
            } finally {
                this.roleAvatarPrefabLoad = null;
            }
        }
        if (refreshId !== this.roleAvatarRefreshId || !this.node.isValid || !this.roleAvatarContent.isValid) {
            return;
        }
        if (!this.roleAvatarPrefab) {
            console.warn(`加载角色头像预制体失败: ${ItemPath.roleAvatarItem}`);
            return;
        }

        roles.forEach((role) => {
            const itemNode = instantiate(this.roleAvatarPrefab);
            this.roleAvatarContent.addChild(itemNode);
            const item = itemNode.getComponent(roleAvatarItemController) ?? itemNode.addComponent(roleAvatarItemController);
            item.initData(role);
            this.roleAvatarItems.push(item);
            const button = itemNode.getComponent(zoomButton) ?? itemNode.addComponent(zoomButton);
            button.onClick = this.clickRoleAvatar.bind(this, role.roleId);
        });
        const defaultRole = roles.find((role) => role.roleId === preferredRoleId)
            ?? roles.find((role) => role.roleId === pData.roleId) ?? roles[0];
        this.clickRoleAvatar(defaultRole.roleId);
    }

    /**显示当前角色的基础信息页面 */
    showInfoPage() {
        this.setDetailPage(0);
        this.refreshSkillIcons();
        const descLab = this.pageList[0]?.getChildByName("descLab")?.getComponent(Label);
        if (descLab) {
            descLab.string = this.selectedRole?.infoDesc ?? "";
        }
        this.refreshRoleLevelInfo();
    }

    /**显示当前角色的皮肤页面 */
    showSkinPage() {
        this.setDetailPage(1);
    }

    bindBtn() {
        this.closeBtn.addComponent(zoomButton).onClick = this.clickCloseBtn.bind(this);
        const leftButton = this.leftBtn.getComponent(zoomButton) ?? this.leftBtn.addComponent(zoomButton);
        leftButton.onClick = this.clickLeftBtn.bind(this);
        const rightButton = this.rightBtn.getComponent(zoomButton) ?? this.rightBtn.addComponent(zoomButton);
        rightButton.onClick = this.clickRightBtn.bind(this);
        const upgradeButton = this.upgradeBtn?.getComponent(zoomButton) ?? this.upgradeBtn?.addComponent(zoomButton);
        if (upgradeButton) {
            upgradeButton.onClick = this.clickUpgradeBtn.bind(this);
        }
        const useButton = this.useBtn?.getComponent(zoomButton) ?? this.useBtn?.addComponent(zoomButton);
        if (useButton) {
            useButton.onClick = this.clickUseBtn.bind(this);
        }
        const buyButton = this.buyBtn?.getComponent(zoomButton) ?? this.buyBtn?.addComponent(zoomButton);
        if (buyButton) buyButton.onClick = this.clickBuyBtn.bind(this);
        this.tabList.forEach((tabNode, index) => {
            tabNode.on(Node.EventType.TOUCH_END, () => {
                this.clickPageTab(index);
            }, this);
        });
    }



    /**根据解锁方式和出战状态切换按钮及段位提示。 */
    private refreshUseButton() {
        const hasSelectedRole = !!this.selectedRole;
        const isUnlocked = hasSelectedRole && pData.isRoleUnlocked(this.selectedRole.roleId);
        const isInBattle = isUnlocked && this.selectedRole.roleId === pData.roleId;
        const needsRank = !isUnlocked && this.selectedRole?.unLockType === RoleUnlockType.rank;
        if (this.useBtn) {
            this.useBtn.active = isUnlocked && !isInBattle;
        }
        if (this.battleLab) {
            this.battleLab.active = isInBattle;
        }
        if (this.buyBtn) {
            this.buyBtn.active = !isUnlocked && this.selectedRole?.unLockType === RoleUnlockType.gold;
            const priceLab = this.buyBtn.getChildByPath('layout/Label')?.getComponent(Label);
            if (priceLab) priceLab.string = String(this.selectedRole?.unlockValue ?? 0);
        }
        if (this.descLab) {
            this.descLab.active = needsRank;
            if (needsRank) {
                const label = this.descLab.getComponent(Label);
                if (label) label.string = `段位达到${rankConfig.getRankName(this.selectedRole.unlockValue)}解锁`;
            }
        }
    }

    /**根据当前角色刷新被动和主动技能图片。 */
    private refreshSkillIcons() {
        const page = this.pageList[0];
        const roleId = this.selectedRole?.roleId;
        const icons: [string, string][] = [
            ["passiveImg", imgPath.passiveIcon],
            ["activeImg", imgPath.activeIcon],
        ];
        for (const [name, path] of icons) {
            const sprite = page?.getChildByName(name)?.getComponent(Sprite);
            if (!sprite) continue;
            ccTools.cancelAssetLoad(sprite);
            sprite.spriteFrame = null;
            if (roleId !== undefined) void ccTools.loadImg(sprite, path + getRoleResourceId(roleId));
        }
    }

    /**刷新当前角色等级对应的技能描述和升级材料 */
    private async refreshRoleLevelInfo() {
        const page = this.pageList[0];
        const roleId = this.selectedRole?.roleId;
        if (!page || roleId === undefined) return;
        const isUnlocked = pData.isRoleUnlocked(roleId);
        const roleLevel = isUnlocked ? pData.getRoleLevel(roleId)
            : (roleLevelConfig.getRoleLevelsById(roleId)[0]?.level ?? 1);
        const levelData = roleLevelConfig.getRoleLevelData(roleId, roleLevel);
        const isMaxLevel = roleLevel >= roleLevelConfig.getMaxLevel(roleId);
        const canUpgrade = isUnlocked && !isMaxLevel;
        const levelLab = page.getChildByName("levelLab")?.getComponent(Label);
        if (levelLab) {
            levelLab.string = `LV.${roleLevel}`;
        }
        const moneyLab = page.getChildByPath("moneyLayout/numLab")?.getComponent(Label);
        if (moneyLab) {
            moneyLab.string = ccTools.formatMonetaryNum(Number(levelData?.upgradeMoney) || 0);
        }
        const moneyLayout = page.getChildByName("moneyLayout");
        const rewardLayout = page.getChildByName("rewardLayout");
        if (moneyLayout) moneyLayout.active = !isMaxLevel;
        if (rewardLayout) rewardLayout.active = !isMaxLevel;
        if (this.upgradeBtn) this.upgradeBtn.active = canUpgrade;
        const setLabel = (name: string, value: string) => {
            const label = page.getChildByName(name)?.getComponent(Label);
            if (label) label.string = value ?? "";
        };
        setLabel("passiveUpgradeLab", isUnlocked ? levelData?.passiveUpgradeDesc : "");
        setLabel("passiveDescLab", levelData?.passiveDesc);
        setLabel("initiativeUpgradeLab", isUnlocked ? levelData?.initiativeUpgradeDesc : "");
        setLabel("initiativeDescLab", levelData?.initiativeDesc);
        await this.refreshUpgradeItems(rewardLayout, !isMaxLevel ? levelData : null);
    }

    private playUpgradeAnim() {
        const skeleton = this.upgradeAnim?.getComponent(sp.Skeleton);
        if (!skeleton) return;
        this.hideUpgradeAnim();
        this.upgradeAnim.active = true;
        skeleton.setCompleteListener(() => this.hideUpgradeAnim());
        skeleton.setAnimation(0, "animation", false);
    }

    private hideUpgradeAnim() {
        if (!this.upgradeAnim) return;
        const skeleton = this.upgradeAnim.getComponent(sp.Skeleton);
        if (skeleton) {
            skeleton.setCompleteListener(null);
            skeleton.clearTracks();
        }
        this.upgradeAnim.active = false;
    }

    /**解析升级材料配置 */
    private parseUpgradeItems(upgradeItem: string | number[][]): [number, number][] {
        try {
            const parsed = typeof upgradeItem === "string" ? JSON.parse(upgradeItem) : upgradeItem;
            if (!Array.isArray(parsed)) return [];
            return parsed.reduce((items: [number, number][], itemData: any) => {
                const itemId = Number(itemData?.[0]);
                const itemNum = Number(itemData?.[1]);
                if (Number.isInteger(itemId) && itemId >= 0 && Number.isFinite(itemNum) && itemNum > 0) {
                    items.push([itemId, itemNum]);
                }
                return items;
            }, []);
        } catch {
            return [];
        }
    }

    /**根据升级材料字符串创建 showItem 展示物品名称和数量 */
    private async refreshUpgradeItems(rewardLayout: Node | null, levelData: JsonRoleLevelData | null) {
        if (!rewardLayout) return;
        ccTools.destroyAllChild(rewardLayout);
        if (!levelData?.upgradeItem) return;
        const upgradeItems = this.parseUpgradeItems(levelData.upgradeItem);
        if (!this.showItemPrefab) {
            if (!this.showItemPrefabLoad) {
                this.showItemPrefabLoad = uiMgr.preLoadPrefab(ItemPath.showItem);
            }
            this.showItemPrefab = await this.showItemPrefabLoad;
            this.showItemPrefabLoad = null;
        }
        if (!this.showItemPrefab || !rewardLayout.isValid) return;
        upgradeItems.forEach(([itemId, itemNum]) => {
            const itemNode = instantiate(this.showItemPrefab);
            rewardLayout.addChild(itemNode);
            (itemNode.getComponent(showItemController) ?? itemNode.addComponent(showItemController))
                .initData(itemId, itemNum);
        });
    }

    /**同步详情页面显隐和页签选中状态 */
    private setDetailPage(index: number) {
        this.selectedPageIndex = index;
        this.pageList.forEach((pageNode, pageIndex) => {
            pageNode.active = !!this.selectedRole && pageIndex === index;
        });
        this.tabList.forEach((tabNode, tabIndex) => {
            const selectNode = tabNode.getChildByName("select");
            if (selectNode) {
                selectNode.active = tabIndex === index;
            }
        });
    }

    /**根据当前角色在页签列表中的位置更新切换按钮 */
    private refreshRoleSwitchButtons() {
        const index = this.roleAvatarItems.findIndex((item) => item.roleData === this.selectedRole);
        this.leftBtn.active = index > 0;
        this.rightBtn.active = index >= 0 && index < this.roleAvatarItems.length - 1;
    }

    /**选择当前页签中的相邻角色，不循环切换 */
    private switchRole(offset: number) {
        const index = this.roleAvatarItems.findIndex((item) => item.roleData === this.selectedRole);
        if (index < 0) {
            return;
        }
        const role = this.roleAvatarItems[index + offset]?.roleData;
        if (role) {
            this.clickRoleAvatar(role.roleId);
        }
    }

    ///
    ///点击事件
    ///

    /**切换角色类型页签，-1 为全部 */
    clickTabBtn(roleType: number, preferredRoleId?: number) {
        if (!this.tabTypes.includes(roleType)) {
            return;
        }
        this.selectedRoleType = roleType;
        this.tabContent.children.forEach((tabNode, index) => {
            const selectNode = tabNode.getChildByName("select");
            if (selectNode) {
                selectNode.active = this.tabTypes[index] === roleType;
            }
        });
        this.refreshRoleAvatars(preferredRoleId);
    }

    /**选择当前列表中的角色头像 */
    clickRoleAvatar(roleId: number) {
        const selectedItem = this.roleAvatarItems.find((item) => item.roleData?.roleId === roleId);
        if (!selectedItem) {
            return;
        }
        this.selectedRole = selectedItem.roleData;
        if (this.roleShow) {
            this.roleShow.setPreviewRoleId(this.selectedRole.roleId);
            this.roleShow.node.active = true;
        }
        this.refreshUseButton();
        this.roleAvatarItems.forEach((item) => item.setSelected(item === selectedItem));
        this.clickPageTab(this.selectedPageIndex);
        this.refreshRoleSwitchButtons();
    }

    /**使用当前浏览的角色，下次出战时生效 */
    private clickUseBtn() {
        const roleId = this.selectedRole?.roleId;
        if (roleId === undefined || roleId === pData.roleId) return;
        pData.setRoleId(roleId);
        this.refreshUseButton();
    }

    /**购买后保持当前预览，解锁角色可再点击使用出战。 */
    private clickBuyBtn() {
        const roleId = this.selectedRole?.roleId;
        if (roleId === undefined) return;
        const result = pData.buyRole(roleId);
        if (result === BuyRoleResult.insufficient) {
            uiMgr.showTips('金币不足');
            return;
        }
        if (result === BuyRoleResult.invalid) {
            uiMgr.showTips('角色解锁配置异常');
            return;
        }
        if (result === BuyRoleResult.success) uiMgr.showTips('角色解锁成功');
        this.roleAvatarItems.forEach(item => item.refreshLock());
        this.refreshUseButton();
        void this.refreshRoleLevelInfo();
    }

    /**切换详情窗口页签：0 基础信息，1 皮肤 */
    clickPageTab(index: number) {
        if (index === 0) {
            this.showInfoPage();
        } else if (index === 1) {
            this.showSkinPage();
        }
    }

    /**点击升级按钮，扣除升级材料和银币并保存新等级 */
    private clickUpgradeBtn() {
        const roleId = this.selectedRole?.roleId;
        if (roleId === undefined || !pData.isRoleUnlocked(roleId)) return;
        const currentLevel = pData.getRoleLevel(roleId);
        const maxLevel = roleLevelConfig.getMaxLevel(roleId);
        if (currentLevel >= maxLevel) return;
        const levelData = roleLevelConfig.getRoleLevelData(roleId, currentLevel);
        if (!levelData) return;
        const upgradeItems = this.parseUpgradeItems(levelData.upgradeItem);
        const upgradeMoney = Math.max(0, Number(levelData.upgradeMoney) || 0);
        const storehouse = pData.getStorehouseData();
        const missingItems = upgradeItems.reduce((items: string[], [itemId, itemNum]) => {
            const storedNum = storehouse.find(([storedItemId]) => storedItemId === itemId)?.[1] ?? 0;
            const missingNum = itemNum - storedNum;
            if (missingNum > 0) {
                const itemName = getItemDataByItemId(itemId)?.name ?? `物品${itemId}`;
                items.push(`${itemName}x${missingNum}`);
            }
            return items;
        }, []);
        if (missingItems.length > 0) {
            uiMgr.showTips(`材料不足：${missingItems.join("、")}`);
            return;
        }
        if (pData.money < upgradeMoney) {
            uiMgr.showTips("银币不足");
            return;
        }
        ccStorageTools.batch(() => {
            if (upgradeItems.length > 0) {
                pData.fixStorehouseDatas(upgradeItems.map(([itemId, itemNum]) => [itemId, -itemNum]));
            }
            if (upgradeMoney > 0) {
                pData.fixMoney(-upgradeMoney);
            }
            pData.setRoleLevel(roleId, currentLevel + 1);
        });
        uiMgr.showTips("升级成功");
        this.playUpgradeAnim();
        audioMgr.playEffect(audioPath.roleUpgrade);
        this.refreshRoleLevelInfo();
    }

    clickLeftBtn() {
        this.switchRole(-1);
    }

    clickRightBtn() {
        this.switchRole(1);
    }

    /**点击关闭 */
    clickCloseBtn() {
        this.onClose();
    }

    onUI_Close() {
        this.hideUpgradeAnim();
        this.roleAvatarRefreshId++;
    }

    protected onDestroy(): void {
        this.roleAvatarRefreshId++;
    }

    onClose() {
        uiMgr.closePage(UIPath.UIRoleStore);
    }
}


