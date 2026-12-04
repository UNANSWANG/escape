import { _decorator, Color, EventTouch, Label, Node, Sprite, UITransform, Vec3, view } from 'cc';
import { UIBase } from './UIBase';
import { imgPath, UIPath } from '../manager/pathConfig';
import { uiMgr } from '../manager/UIManager';
import { zoomButton } from '../extention/zoomButton';
import { ccStorageTools } from '../extention/storageTools';
import { configData, GameEvent, QualityColorArr, SaveKey } from '../manager/configData';
import { gm } from '../manager/gm';
import List from '../sdk/virtualList/List';
import { pData } from '../manager/playerData';
import { equipmentConfig } from '../json/jsonEquipment';
import { weaponsConfig } from '../json/jsonWeapons';
import { itemConfig } from '../json/jsonItem';
import { itemController } from '../controller/itemController';
import { ccTools } from '../extention/generalTools';
const { ccclass, property } = _decorator;

interface StorehouseListItem {
    itemId: number;
    num: number;
}

@ccclass('UIStorehouse')
export class UIStorehouse extends UIBase {
    @property(Node)
    closeBtn: Node;

    @property(Node)
    sortBtn: Node;

    @property(Node)
    sellSwitchBtn: Node;

    @property(Node)
    weapons_0: Node;

    @property(Node)
    weapons_1: Node;

    @property(Node)
    knife: Node;

    @property(Node)
    head: Node;

    @property(Node)
    armor: Node;

    @property(Node)
    backpack: Node;

    @property(Node)
    showWeaponNode: Node;

    @property(Node)
    equipBtn: Node;

    @property(Node)
    removeBtn: Node;

    @property(Node)
    sellMask: Node;

    @property(Node)
    selectAllBtn: Node;

    @property(Node)
    sellBtn: Node;

    @property(Node)
    cancelBtn: Node;

    @property(Node)
    sellPriceNode: Node;

    @property(List)
    scrolList: List;

    @property([Node])
    tabBtns: Node[] = [];

    private selectedTabIndex = 0;
    private isShowEquipment = 0;
    private readonly minItemCount = 20;
    private listData: StorehouseListItem[] = [];
    private selectedEquipmentNode: Node = null;
    private selectedStorehouseIndex = -1;
    private isListScrolling = false;
    private isBatchSellMode = false;
    private readonly sellItemCounts = new Map<number, number>();
    private readonly renderedItemIndexes = new Map<Node, number>();
    private readonly tempWorldPosition = new Vec3();
    private readonly tempLocalPosition = new Vec3();

    protected onLoad(): void {
        this.bindBtn();
        this.hideAllSelect();
        this.setBatchSellMode(false);
    }

    onUI_Open() {
        this.setBatchSellMode(false);
        this.initData();
    }

    initData() {
        this.clickTabBtn(this.selectedTabIndex);
        this.isShowEquipment = ccStorageTools.getNumberData(SaveKey.isShowEquipment) === 1 ? 1 : 0;
        this.refreshEquipmentDisplay();
        this.refreshWeaponNames();
        this.refreshEquipmentNames();
    }

    /**根据装备栏前三项刷新武器名称和图标，空槽显示 weaponNone。 */
    private refreshWeaponNames() {
        const weaponNodes = [this.weapons_0, this.weapons_1, this.knife];
        weaponNodes.forEach((weaponNode, slotIndex) => {
            const weaponData = weaponsConfig.getDataByItemId(pData.equipmentIds[slotIndex]);
            const weaponImg = weaponNode?.getChildByName("img")?.getComponent(Sprite);
            if (weaponImg) {
                weaponImg.node.active = true;
                weaponImg.spriteFrame = null;
                const iconPath = weaponData ? imgPath.weaponIcon + weaponData.itemId : imgPath.weaponNone;
                ccTools.loadImg(weaponImg, iconPath);
            }

            const nameLab = weaponNode?.getChildByName("nameLab")?.getComponent(Label);
            if (!nameLab) {
                return;
            }

            nameLab.string = weaponData?.name ?? "";
            nameLab.color = new Color(QualityColorArr[weaponData?.quality] ?? "#FFFFFF");
        });
    }

    /**根据装备栏后三项刷新头盔、护甲和背包名称及图标。 */
    private refreshEquipmentNames() {
        const equipmentNodes = [this.head, this.armor, this.backpack];
        equipmentNodes.forEach((equipmentNode, index) => {
            const slotIndex = index + 3;
            const equipmentData = equipmentConfig.getDataByItemId(pData.equipmentIds[slotIndex]);
            const equipmentImg = equipmentNode.getChildByName("img").getComponent(Sprite);
            ccTools.cancelAssetLoad(equipmentImg);
            equipmentImg.spriteFrame = null;
            const iconPath = equipmentData
                ? imgPath.equipIcon + equipmentData.itemId
                : index === 0 ? imgPath.headNone : index === 1 ? imgPath.armorNone : "";
            equipmentImg.node.active = !!iconPath;
            if (iconPath) ccTools.loadImg(equipmentImg, iconPath);

            const nameLab = equipmentNode?.getChildByName("nameLab")?.getComponent(Label);
            if (!nameLab) return;
            nameLab.string = equipmentData?.name ?? "";
            nameLab.color = new Color(QualityColorArr[equipmentData?.quality] ?? "#FFFFFF");
        });
    }

    bindBtn() {
        this.closeBtn.addComponent(zoomButton).onClick = this.clickCloseBtn.bind(this);
        this.sortBtn.addComponent(zoomButton).onClick = this.clickSortBtn.bind(this);
        this.sellSwitchBtn.addComponent(zoomButton).onClick = this.clickSellSwitchBtn.bind(this);
        this.selectAllBtn.addComponent(zoomButton).onClick = this.clickSelectAllBtn.bind(this);
        this.sellBtn.addComponent(zoomButton).onClick = this.clickSellBtn.bind(this);
        this.cancelBtn.addComponent(zoomButton).onClick = this.clickCancelBtn.bind(this);
        this.equipBtn.addComponent(zoomButton).onClick = this.clickEquipBtn.bind(this);
        this.removeBtn.addComponent(zoomButton).onClick = this.clickRemoveBtn.bind(this);
        this.showWeaponNode.addComponent(zoomButton).onClick = this.clickShowWeaponBtn.bind(this);
        this.weapons_0.on(Node.EventType.TOUCH_END, this.clickWeaponsBtn.bind(this, 0));
        this.weapons_1.on(Node.EventType.TOUCH_END, this.clickWeaponsBtn.bind(this, 1));
        this.knife.on(Node.EventType.TOUCH_END, this.clickKnifeBtn, this);
        this.head.on(Node.EventType.TOUCH_END, this.clickHeadBtn, this);
        this.armor.on(Node.EventType.TOUCH_END, this.clickArmorBtn, this);
        this.backpack.on(Node.EventType.TOUCH_END, this.clickBackpackBtn, this);
        this.node.on(Node.EventType.TOUCH_END, this.clickBlankArea, this);
        this.scrolList.node.on('scrolling', this.onListScrolling, this);
        this.scrolList.node.on('scroll-ended', this.onListScrollEnded, this);
        for (let i = 0; i < this.tabBtns.length; i++) {
            this.tabBtns[i].on(Node.EventType.TOUCH_END, this.clickTabBtn.bind(this, i));
        }
    }

    /**渲染数据 */
    onListRender(item: any, idx: number) {
        item.off(Node.EventType.TOUCH_END, this.clickStorehouseItem, this);
        item.on(Node.EventType.TOUCH_END, this.clickStorehouseItem, this);
        this.renderedItemIndexes.set(item, idx);

        const selectNode = item.getChildByName("select");
        if (selectNode) {
            selectNode.active = !this.isBatchSellMode
                && idx === this.selectedStorehouseIndex
                && !!this.listData[idx];
        }
        this.refreshSellItemDisplay(item, idx);

        const contentNode = item?.getChildByName("content");
        const itemNode = contentNode?.children?.[0];
        if (!itemNode) {
            return;
        }

        const listItem = this.listData[idx];
        if (!listItem) {
            itemNode.active = false;
            return;
        }

        itemNode.active = true;
        const itemComp = itemNode.getComponent(itemController);
        if (!itemComp) {
            return;
        }

        itemComp.initData(listItem.itemId, listItem.num);
        const capacityNode = itemNode.getChildByName("normal")?.getChildByName("capacityLayout");
        if (capacityNode) {
            capacityNode.active = false;
        }

        const valueNode = itemNode.getChildByName("normal")?.getChildByName("valueLab");
        if (valueNode) {
            const isEquipment = !!weaponsConfig.getDataByItemId(listItem.itemId)
                || !!equipmentConfig.getDataByItemId(listItem.itemId);
            valueNode.active = !isEquipment;
        }
    }

    /**点击仓库物品并刷新右侧选中状态。 */
    private clickStorehouseItem(event: EventTouch) {
        if (this.isListScrolling || this.isTouchMoved(event)) {
            this.hideAllSelect();
            return;
        }

        const itemNode = event.currentTarget as Node;
        const itemIndex = this.renderedItemIndexes.get(itemNode);
        if (itemIndex === undefined) {
            this.hideAllSelect();
            return;
        }
        const listItem = this.listData[itemIndex];
        if (!listItem) {
            this.hideAllSelect();
            return;
        }

        if (this.isBatchSellMode) {
            if (this.sellItemCounts.has(listItem.itemId)) {
                this.sellItemCounts.delete(listItem.itemId);
            } else {
                this.sellItemCounts.set(listItem.itemId, Math.max(1, Math.floor(listItem.num)));
            }
            this.refreshSellItemDisplay(itemNode, itemIndex);
            this.refreshSellPrice();
            return;
        }

        this.selectedEquipmentNode = null;
        this.selectedStorehouseIndex = itemIndex;
        this.refreshSelect();

        if (this.isEquipment(listItem.itemId)) {
            this.moveEquipButtonToItemRight(itemNode);
        }
    }

    /**刷新左右两侧选中框及操作按钮。 */
    private refreshSelect() {
        for (const equipmentNode of this.getEquipmentNodes()) {
            const selectNode = equipmentNode?.getChildByName("select");
            if (selectNode) {
                selectNode.active = equipmentNode === this.selectedEquipmentNode;
            }
        }

        for (const [itemNode, itemIndex] of this.renderedItemIndexes) {
            const selectNode = itemNode?.getChildByName("select");
            if (selectNode) {
                selectNode.active = !this.isBatchSellMode
                    && itemIndex === this.selectedStorehouseIndex
                    && !!this.listData[itemIndex];
            }
        }

        const selectedStorehouseItem = this.listData[this.selectedStorehouseIndex];
        const selectedEquipmentSlot = this.getEquipmentNodes().indexOf(this.selectedEquipmentNode);
        this.removeBtn.active = !this.isBatchSellMode
            && selectedEquipmentSlot >= 0
            && this.getEquippedItemId(selectedEquipmentSlot) >= 0;
        this.equipBtn.active = !this.isBatchSellMode
            && !!selectedStorehouseItem
            && this.isEquipment(selectedStorehouseItem.itemId);
    }

    /**取消左右两侧的全部选中状态。 */
    private hideAllSelect() {
        this.selectedEquipmentNode = null;
        this.selectedStorehouseIndex = -1;
        this.refreshSelect();
    }

    private setBatchSellMode(isBatchSellMode: boolean) {
        this.isBatchSellMode = isBatchSellMode;
        this.sellItemCounts.clear();
        this.sortBtn.active = !isBatchSellMode;
        this.sellSwitchBtn.active = !isBatchSellMode;
        this.sellMask.active = isBatchSellMode;
        this.selectAllBtn.active = isBatchSellMode && this.selectedTabIndex !== 1;
        this.sellBtn.active = isBatchSellMode;
        this.cancelBtn.active = isBatchSellMode;
        this.sellPriceNode.active = isBatchSellMode;
        this.refreshSelect();
        this.refreshRenderedSellItems();
        this.refreshSellPrice();
    }

    /**刷新当前已渲染格子的批量出售显示。 */
    private refreshRenderedSellItems() {
        for (const [itemNode, itemIndex] of this.renderedItemIndexes) {
            this.refreshSellItemDisplay(itemNode, itemIndex);
        }
    }

    /**刷新单个格子的出售选择及数量控制。 */
    private refreshSellItemDisplay(itemNode: Node, itemIndex: number) {
        const sellNode = itemNode?.getChildByName("sellNode");
        if (!sellNode) {
            return;
        }

        const listItem = this.listData[itemIndex];
        const selectedCount = listItem ? this.sellItemCounts.get(listItem.itemId) : undefined;
        sellNode.active = this.isBatchSellMode && selectedCount !== undefined;

        const leftNode = sellNode.getChildByName("left");
        const rightNode = sellNode.getChildByName("right");
        const numMask = sellNode.getChildByName("numMask");
        const numLabNode = sellNode.getChildByName("numLab");
        leftNode?.off(Node.EventType.TOUCH_END, this.clickSellLeftBtn, this);
        rightNode?.off(Node.EventType.TOUCH_END, this.clickSellRightBtn, this);
        leftNode?.on(Node.EventType.TOUCH_END, this.clickSellLeftBtn, this);
        rightNode?.on(Node.EventType.TOUCH_END, this.clickSellRightBtn, this);

        if (!listItem || selectedCount === undefined) {
            return;
        }

        const showCountControls = Math.floor(listItem.num) > 1;
        if (leftNode) {
            leftNode.active = showCountControls;
        }
        if (rightNode) {
            rightNode.active = showCountControls;
        }
        if (numMask) {
            numMask.active = showCountControls;
        }

        if (numLabNode) {
            numLabNode.active = showCountControls;
            const numLab = numLabNode.getComponent(Label);
            if (numLab) {
                numLab.string = `${selectedCount}`;
            }
        }
    }

    /**根据出售数量刷新总价格。 */
    private refreshSellPrice() {
        let silverPrice = 0;
        let goldPrice = 0;
        for (const [itemId, count] of this.sellItemCounts) {
            const price = this.getItemSellPrice(itemId) * count;
            if (this.isGoldSellItem(itemId)) {
                goldPrice += price;
            } else {
                silverPrice += price;
            }
        }
        const silverLabel = this.sellPriceNode.getChildByName("moneyLab1")?.getComponent(Label);
        const goldLabel = this.sellPriceNode.getChildByName("moneyLab2")?.getComponent(Label);
        this.sellPriceNode.getChildByName("money").active = true;
        this.sellPriceNode.getChildByName("moneyLab1").active = true;
        this.sellPriceNode.getChildByName("money2").active = goldPrice > 0;
        this.sellPriceNode.getChildByName("moneyLab2").active = goldPrice > 0;
        if (silverLabel) {
            silverLabel.string = ccTools.formatMonetaryNum(silverPrice);
        }
        if (goldLabel) {
            goldLabel.string = ccTools.formatMonetaryNum(goldPrice);
        }
    }

    private isGoldSellItem(itemId: number): boolean {
        return weaponsConfig.getDataByItemId(itemId)?.currencyType === 1;
    }

    /**获取单个物品的实际出售价格。 */
    private getItemSellPrice(itemId: number): number {
        const weaponData = weaponsConfig.getDataByItemId(itemId);
        const equipmentData = equipmentConfig.getDataByItemId(itemId);
        if (weaponData || equipmentData) {
            const equipmentValue = Number(weaponData?.value ?? equipmentData?.value) || 0;
            const sellPercent = Math.max(0, Number(configData.equipmentSellPercent) || 0);
            return Math.floor(equipmentValue * sellPercent);
        }
        return Math.max(0, Math.floor(Number(itemConfig.getDataByItemId(itemId)?.value) || 0));
    }

    /**从出售数量按钮向上找到对应的虚拟列表格子。 */
    private getRenderedItemNode(targetNode: Node): Node | null {
        let currentNode = targetNode;
        while (currentNode) {
            if (this.renderedItemIndexes.has(currentNode)) {
                return currentNode;
            }
            currentNode = currentNode.parent;
        }
        return null;
    }

    private changeSellItemCount(event: EventTouch, changeCount: number) {
        event.propagationStopped = true;
        if (this.isTouchMoved(event)) {
            return;
        }

        const itemNode = this.getRenderedItemNode(event.currentTarget as Node);
        const itemIndex = itemNode ? this.renderedItemIndexes.get(itemNode) : undefined;
        const listItem = itemIndex === undefined ? null : this.listData[itemIndex];
        if (!itemNode || itemIndex === undefined || !listItem) {
            return;
        }

        const currentCount = this.sellItemCounts.get(listItem.itemId);
        if (currentCount === undefined) {
            return;
        }

        const maxCount = Math.max(1, Math.floor(listItem.num));
        this.sellItemCounts.set(
            listItem.itemId,
            Math.min(maxCount, Math.max(1, currentCount + changeCount)),
        );
        this.refreshSellItemDisplay(itemNode, itemIndex);
        this.refreshSellPrice();
    }

    private clickSellLeftBtn(event: EventTouch) {
        this.changeSellItemCount(event, -1);
    }

    private clickSellRightBtn(event: EventTouch) {
        this.changeSellItemCount(event, 1);
    }

    /**选中左侧已装备的武器或装备。 */
    private selectEquipment(event: EventTouch) {
        this.selectedEquipmentNode = event.currentTarget as Node;
        this.selectedStorehouseIndex = -1;
        this.refreshSelect();
    }

    /**将装备按钮移动到右侧选中物品的右边。 */
    private moveEquipButtonToItemRight(itemNode: Node) {
        const itemTransform = itemNode.getComponent(UITransform);
        const buttonTransform = this.equipBtn.getComponent(UITransform);
        const buttonParentTransform = this.equipBtn.parent?.getComponent(UITransform);
        if (!itemTransform || !buttonTransform || !buttonParentTransform) {
            return;
        }

        this.setEquipButtonAtItemEdge(itemTransform, buttonTransform, buttonParentTransform, true);
        if (this.isEquipButtonOutsideVisibleArea(buttonTransform)) {
            this.setEquipButtonAtItemEdge(itemTransform, buttonTransform, buttonParentTransform, false);
        }
    }

    private setEquipButtonAtItemEdge(
        itemTransform: UITransform,
        buttonTransform: UITransform,
        buttonParentTransform: UITransform,
        isRightSide: boolean,
    ) {
        this.tempLocalPosition.set(
            isRightSide
                ? itemTransform.width * (1 - itemTransform.anchorX)
                : -itemTransform.width * itemTransform.anchorX,
            itemTransform.height * (0.5 - itemTransform.anchorY),
            0,
        );
        itemTransform.convertToWorldSpaceAR(this.tempLocalPosition, this.tempWorldPosition);
        buttonParentTransform.convertToNodeSpaceAR(this.tempWorldPosition, this.tempLocalPosition);

        const buttonWidth = buttonTransform.width * Math.abs(this.equipBtn.scale.x);
        const buttonHeight = buttonTransform.height * Math.abs(this.equipBtn.scale.y);
        this.tempLocalPosition.x += isRightSide
            ? buttonWidth * buttonTransform.anchorX
            : -buttonWidth * (1 - buttonTransform.anchorX);
        this.tempLocalPosition.y += buttonHeight * (buttonTransform.anchorY - 0.5);
        this.equipBtn.setPosition(this.tempLocalPosition);
    }

    private isEquipButtonOutsideVisibleArea(buttonTransform: UITransform): boolean {
        const buttonRect = buttonTransform.getBoundingBoxToWorld();
        const visibleOrigin = view.getVisibleOrigin();
        const visibleSize = view.getVisibleSize();
        const visibleRight = visibleOrigin.x + visibleSize.width;
        const visibleTop = visibleOrigin.y + visibleSize.height;
        return buttonRect.x < visibleOrigin.x
            || buttonRect.y < visibleOrigin.y
            || buttonRect.x + buttonRect.width > visibleRight
            || buttonRect.y + buttonRect.height > visibleTop;
    }

    private getEquipmentNodes(): Node[] {
        return [this.weapons_0, this.weapons_1, this.knife, this.head, this.armor, this.backpack];
    }

    private isEquipment(itemId: number): boolean {
        return !!weaponsConfig.getDataByItemId(itemId) || !!equipmentConfig.getDataByItemId(itemId);
    }

    /**根据物品配置获取应该装备到的槽位。 */
    private getEquipmentSlotIndex(itemId: number): number {
        const weaponData = weaponsConfig.getDataByItemId(itemId);
        if (weaponData) {
            if (weaponData.type === 0) {
                return 2;
            }
            if (pData.equipmentIds[0] < 0) {
                return 0;
            }
            if (pData.equipmentIds[1] < 0) {
                return 1;
            }
            return 0;
        }

        const equipmentData = equipmentConfig.getDataByItemId(itemId);
        if (!equipmentData) {
            return -1;
        }
        if (equipmentData.type === 0) {
            return 3;
        }
        if (equipmentData.type === 1) {
            return 4;
        }
        if (equipmentData.type === 2) {
            return 5;
        }
        return -1;
    }

    /**获取指定槽位当前装备对应的仓库物品 id。 */
    private getEquippedItemId(slotIndex: number): number {
        const equipmentId = pData.equipmentIds[slotIndex];
        if (equipmentId === pData.getDefaultEquipmentId(slotIndex)) {
            return -1;
        }

        return equipmentId;
    }

    /**装备变化后刷新装备名称和当前仓库列表。 */
    private refreshAfterEquipmentChange() {
        this.refreshWeaponNames();
        this.refreshEquipmentNames();
        this.clickTabBtn(this.selectedTabIndex);
    }

    private isTouchMoved(event: EventTouch): boolean {
        const startPosition = event.getUIStartLocation();
        const endPosition = event.getUILocation();
        return Math.abs(endPosition.x - startPosition.x) > 10
            || Math.abs(endPosition.y - startPosition.y) > 10;
    }

    private onListScrolling() {
        this.isListScrolling = true;
        this.hideAllSelect();
    }

    private onListScrollEnded() {
        this.isListScrolling = false;
    }

    /**点击页面其他区域时取消选中。 */
    private clickBlankArea(event: EventTouch) {
        const targetNode = event.target as Node;
        if (this.isNodeInside(targetNode, this.equipBtn)
            || this.isNodeInside(targetNode, this.removeBtn)
            || this.getEquipmentNodes().some((equipmentNode) => this.isNodeInside(targetNode, equipmentNode))
            || Array.from(this.renderedItemIndexes.keys()).some((itemNode) => this.isNodeInside(targetNode, itemNode))) {
            return;
        }
        this.hideAllSelect();
    }

    private isNodeInside(targetNode: Node, parentNode: Node): boolean {
        let currentNode = targetNode;
        while (currentNode) {
            if (currentNode === parentNode) {
                return true;
            }
            currentNode = currentNode.parent;
        }
        return false;
    }

    private getTabData(index: number): StorehouseListItem[] {
        const storehouseData = pData.getStorehouseData();
        return storehouseData
            .filter((itemData) => Array.isArray(itemData) && itemData.length >= 2)
            .filter(([itemId]) => {
                if (index === 0) {
                    return true;
                }
                if (index === 1) {
                    return !!weaponsConfig.getDataByItemId(itemId) || !!equipmentConfig.getDataByItemId(itemId);
                }
                return !!itemConfig.getDataByItemId(itemId);
            })
            .map(([itemId, num]) => ({ itemId, num }));
    }

    /**刷新装备显示状态 */
    private refreshEquipmentDisplay() {
        const isVisible = this.isShowEquipment === 0;
        const equipmentNode = this.showWeaponNode?.parent?.getChildByName("equipmentNode");
        if (equipmentNode) {
            equipmentNode.active = isVisible;
        }

        const checkNode = this.showWeaponNode?.getChildByName("check");
        if (checkNode) {
            checkNode.active = isVisible;
        }
    }



    /**播放出售所得货币飞向主界面货币栏的动画。 */
    private playSellRewardAnimation(
        currencyNodeName: string,
        targetPosition: Vec3,
        amount: number,
        complete: () => void,
    ) {
        const sourceNode = this.sellPriceNode?.getChildByName(currencyNodeName)?.getChildByName("img");
        if (!sourceNode?.isValid || amount <= 0) {
            complete();
            return;
        }

        const targetNode = new Node(`${currencyNodeName}RewardTarget`);
        this.node.addChild(targetNode);
        targetNode.setWorldPosition(targetPosition);
        uiMgr.playRewardAnim(sourceNode, targetNode, amount, () => {
            targetNode.destroy();
            complete();
        });
    }

    ///
    ///点击事件
    ///
    /**点击排序 */
    clickSortBtn() {
        pData.sortStorehouseData((itemA, itemB) => {
            const itemIdA = itemA[0];
            const itemIdB = itemB[0];
            const weaponA = weaponsConfig.getDataByItemId(itemIdA);
            const weaponB = weaponsConfig.getDataByItemId(itemIdB);
            const equipmentA = equipmentConfig.getDataByItemId(itemIdA);
            const equipmentB = equipmentConfig.getDataByItemId(itemIdB);
            const collectionA = itemConfig.getDataByItemId(itemIdA);
            const collectionB = itemConfig.getDataByItemId(itemIdB);
            const groupA = weaponA || equipmentA ? 0 : collectionA ? 1 : 2;
            const groupB = weaponB || equipmentB ? 0 : collectionB ? 1 : 2;
            if (groupA !== groupB) {
                return groupA - groupB;
            }
            const qualityA = Number(weaponA?.quality ?? equipmentA?.quality ?? collectionA?.quality ?? 0);
            const qualityB = Number(weaponB?.quality ?? equipmentB?.quality ?? collectionB?.quality ?? 0);
            if (qualityA !== qualityB) {
                return qualityB - qualityA;
            }
            const categoryA = weaponA ? 0 : equipmentA ? 1 : collectionA ? 2 : 3;
            const categoryB = weaponB ? 0 : equipmentB ? 1 : collectionB ? 2 : 3;

            if (categoryA !== categoryB) {
                return categoryA - categoryB;
            }
            if (weaponA && weaponB) {
                return (Number(weaponA.type) || 0) - (Number(weaponB.type) || 0);
            }
            if (equipmentA && equipmentB) {
                return (Number(equipmentA.type) || 0) - (Number(equipmentB.type) || 0);
            }
            return 0;
        });
        uiMgr.showTips("整理完成");
        this.clickTabBtn(this.selectedTabIndex);
    }

    /**点击批量出售开关 */
    clickSellSwitchBtn(event: EventTouch) {
        this.hideAllSelect();
        this.setBatchSellMode(true);
    }

    /**点击全选，保留已选物品，并选中当前页签中尚未选中的低品质藏品。 */
    clickSelectAllBtn() {
        for (const listItem of this.listData) {
            if (this.sellItemCounts.has(listItem.itemId)) {
                continue;
            }

            const itemData = itemConfig.getDataByItemId(listItem.itemId);
            const quality = Number(itemData?.quality);
            if (!itemData || !Number.isFinite(quality) || quality >= 4) {
                continue;
            }

            const maxCount = Math.max(0, Math.floor(listItem.num));
            if (maxCount > 0) {
                this.sellItemCounts.set(listItem.itemId, maxCount);
            }
        }
        this.refreshRenderedSellItems();
        this.refreshSellPrice();
    }

    /**出售全部已选择的物品。 */
    clickSellBtn() {
        const currentItemCounts = new Map<number, number>();
        for (const [itemId, count] of pData.getStorehouseData()) {
            currentItemCounts.set(itemId, count);
        }

        const storehouseChanges: number[][] = [];
        let silverPrice = 0;
        let goldPrice = 0;
        for (const [itemId, selectedCount] of this.sellItemCounts) {
            const availableCount = Math.max(0, Math.floor(currentItemCounts.get(itemId) ?? 0));
            const sellCount = Math.min(availableCount, Math.max(0, Math.floor(selectedCount)));
            if (sellCount <= 0) {
                continue;
            }

            storehouseChanges.push([itemId, -sellCount]);
            const price = this.getItemSellPrice(itemId) * sellCount;
            if (this.isGoldSellItem(itemId)) {
                goldPrice += price;
            } else {
                silverPrice += price;
            }
        }

        if (storehouseChanges.length === 0) {
            uiMgr.showTips("请选择出售物品");
            return;
        }

        pData.fixStorehouseDatas(storehouseChanges);
        if (silverPrice > 0) {
            this.playSellRewardAnimation("money", uiMgr.moneyTargetPos, silverPrice, () => {
                pData.fixMoney(silverPrice);
            });
        }
        if (goldPrice > 0) {
            this.playSellRewardAnimation("money2", uiMgr.goldTargetPos, goldPrice, () => {
                pData.fixGold(goldPrice);
            });
        }
        this.sellItemCounts.clear();
        this.clickTabBtn(this.selectedTabIndex);
        this.refreshRenderedSellItems();
        this.refreshSellPrice();
        uiMgr.showTips("出售成功");
    }

    /**点击取消批量出售 */
    clickCancelBtn() {
        this.hideAllSelect();
        this.setBatchSellMode(false);
    }

    /**点击武器 */
    clickWeaponsBtn(index: number, event: EventTouch) {
        this.selectEquipment(event);
        console.log("点击武器", index);
    }

    /**点击刀 */
    clickKnifeBtn(event: EventTouch) {
        this.selectEquipment(event);
        console.log("点击刀");
    }

    /**点击头 */
    clickHeadBtn(event: EventTouch) {
        this.selectEquipment(event);
        console.log("点击头");
    }

    /**点击护甲 */
    clickArmorBtn(event: EventTouch) {
        this.selectEquipment(event);
        console.log("点击护甲");
    }

    /**点击背包 */
    clickBackpackBtn(event: EventTouch) {
        this.selectEquipment(event);
        console.log("点击背包");
    }

    /**点击装备按钮。 */
    clickEquipBtn() {
        const selectedItem = this.listData[this.selectedStorehouseIndex];
        if (!selectedItem || selectedItem.num <= 0) {
            this.hideAllSelect();
            return;
        }

        const slotIndex = this.getEquipmentSlotIndex(selectedItem.itemId);
        const equipmentId = selectedItem.itemId;
        if (slotIndex < 0 || equipmentId < 0) {
            this.hideAllSelect();
            return;
        }

        const replacedItemId = this.getEquippedItemId(slotIndex);
        const storehouseChanges = [[selectedItem.itemId, -1]];
        if (replacedItemId >= 0) {
            storehouseChanges.push([replacedItemId, 1]);
        }
        ccStorageTools.batch(() => {
            pData.setEquipmentId(slotIndex, equipmentId);
            pData.fixStorehouseDatas(storehouseChanges);
        });
        this.refreshAfterEquipmentChange();
    }

    /**点击卸下按钮。 */
    clickRemoveBtn() {
        const slotIndex = this.getEquipmentNodes().indexOf(this.selectedEquipmentNode);
        if (slotIndex < 0) {
            this.hideAllSelect();
            return;
        }

        const removedItemId = this.getEquippedItemId(slotIndex);
        const isRemoved = removedItemId >= 0 && ccStorageTools.batch(() => {
            if (!pData.removeEquipment(slotIndex)) return false;
            pData.fixStorehouseData(removedItemId, 1);
            return true;
        });
        if (!isRemoved) {
            this.hideAllSelect();
            return;
        }

        this.refreshAfterEquipmentChange();
    }

    /**点击显示装备开关 */
    clickShowWeaponBtn() {
        this.isShowEquipment = this.isShowEquipment === 0 ? 1 : 0;
        ccStorageTools.setData(SaveKey.isShowEquipment, this.isShowEquipment);
        this.refreshEquipmentDisplay();
        gm.Event.emit(GameEvent.refreshEquipmentDisplay);
    }

    /**点击页签 */
    clickTabBtn(index: number) {
        if (index < 0 || index >= this.tabBtns.length || index > 2) {
            return;
        }

        this.hideAllSelect();
        this.selectedTabIndex = index;
        this.selectAllBtn.active = this.isBatchSellMode && this.selectedTabIndex !== 1;
        this.listData = this.getTabData(index);
        for (let i = 0; i < this.tabBtns.length; i++) {
            const selectNode = this.tabBtns[i]?.getChildByName("select");
            if (selectNode) {
                selectNode.active = i === this.selectedTabIndex;
            }
        }

        if (this.scrolList) {
            this.scrolList.numItems = Math.max(this.minItemCount, this.listData.length);
            this.scrolList.scrollTo(0, 0);
        }
    }

    /**点击关闭 */
    clickCloseBtn() {
        this.onClose();
    }

    onClose() {
        uiMgr.closePage(UIPath.UIStorehouse);
    }
}


