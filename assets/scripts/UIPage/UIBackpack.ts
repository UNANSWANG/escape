import { _decorator, Node, Prefab, instantiate, Label, Sprite, EventTouch, Layout, Color } from 'cc';
import { UIBase } from './UIBase';
import { audioPath, imgPath, ItemPath, UIPath } from '../manager/pathConfig';
import { audioMgr } from '../manager/audioManager';
import { uiMgr } from '../manager/UIManager';
import { zoomButton } from '../extention/zoomButton';
import { ccTools } from '../extention/generalTools';
import { getItemDataByItemId } from '../json/jsonItemData';
import { JsonItemData } from '../json/jsonItem';
import { pData } from '../manager/playerData';
import { itemController } from '../controller/itemController';
import { configData, QualityColorArr } from '../manager/configData';
import { weaponsConfig } from '../json/jsonWeapons';
import { equipmentConfig } from '../json/jsonEquipment';
import { containerController } from '../controller/containerController';
const { ccclass, property } = _decorator;


@ccclass('UIBackpack')
export class UIBackpack extends UIBase {
    @property(Node)
    closeBtn: Node;

    @property(Node)
    discardBtn: Node;

    @property(Node)
    searchNode: Node;

    @property(Node)
    container: Node;

    @property(Label)
    containerTitleLab: Label;

    @property(Label)
    valueLab: Label;

    @property(Node)
    backpackContainer: Node;

    @property(Label)
    capacityLab: Label;

    @property(Sprite)
    capacitySp: Sprite;

    private itemPrefab: Prefab = null;

    /** 当前打开容器传入的物品 itemId */
    itemData: number[] = [];
    /** 当前容器各物品是否已经完成加载展示。 */
    private revealedItemStates: boolean[] = null;
    /** 当前搜索的容器，用于将完成事件发给对应的场景节点。 */
    private sourceContainer: containerController = null;
    /** 当前正在播放加载动画的物品。 */
    private loadingItem: itemController = null;
    /** 当前页面是否正在依次展示容器物品。 */
    private isRevealingContainerItems = false;
    /** 当前选中的容器格子。 */
    private selectedContainerSlot: Node = null;
    /** 当前选中的背包格子。 */
    private selectedBackpackSlot: Node = null;

    protected onLoad(): void {
        this.bindBtn();
        this.bindContainerSlots();
        this.syncBackpackSlots();
        this.bindBackpackSlots();
        this.discardBtn.active = false;
    }

    async onUI_Open(data?: { showSearchNode?: boolean; itemData?: number[]; revealedItemStates?: boolean[]; sourceContainer?: containerController }) {
        this.stopContainerItemReveal();
        const source = data?.sourceContainer;
        const showSearch = !!data?.showSearchNode
            && (!source || (source.isValid && source.node.activeInHierarchy && !!source.getInteractionBounds()));
        this.setSourceContainer(showSearch ? (source ?? null) : null);
        if (this.searchNode) {
            this.searchNode.active = showSearch;
        }
        this.itemData = showSearch ? (data.itemData ?? []) : [];
        this.revealedItemStates = showSearch ? (data.revealedItemStates ?? []) : null;
        const containerData = this.sourceContainer?.getDisplayData();
        this.containerTitleLab.string = containerData?.name ?? "";
        this.containerTitleLab.color = new Color(containerData?.fontColor || "#FFFFFF");
        this.hideAllSelect();
        if (!this.itemPrefab) {
            this.itemPrefab = await uiMgr.preLoadPrefab(ItemPath.item);
        }
        if (!this.itemPrefab) {
            console.warn(`加载背包物品预制体失败: ${ItemPath.item}`);
            return;
        }
        this.initData();
    }

    /** 初始化背包与当前打开容器的显示。 */
    initData() {
        this.refreshEquipmentDisplay();
        this.initContainer();
        this.initBackpack();
        this.refreshBackpack();
        this.startContainerItemReveal();
    }

    private refreshEquipmentDisplay() {
        const equipmentNode = this.node.getChildByName("backpack")?.getChildByName("equipmentNode");
        const slotNames = ["weapons_0", "weapons_1", "knife", "head", "armor", "backpack"];
        slotNames.forEach((slotName, slotIndex) => {
            const slotNode = equipmentNode?.getChildByName(slotName);
            const equipmentId = pData.equipmentIds[slotIndex];
            const equipmentData = slotIndex < 3
                ? weaponsConfig.getDataByItemId(equipmentId)
                : equipmentConfig.getDataByItemId(equipmentId);
            const equipmentImg = slotNode.getChildByName("img").getComponent(Sprite);
            ccTools.cancelAssetLoad(equipmentImg);
            equipmentImg.spriteFrame = null;
            const iconPath = equipmentData
                ? (slotIndex < 3 ? imgPath.weaponIcon : imgPath.equipIcon) + equipmentData.itemId
                : slotIndex < 3 ? imgPath.weaponNone
                    : slotIndex === 3 ? imgPath.headNone : slotIndex === 4 ? imgPath.armorNone : "";
            equipmentImg.node.active = !!iconPath;
            if (iconPath) ccTools.loadImg(equipmentImg, iconPath);

            const nameLab = slotNode?.getChildByName("nameLab")?.getComponent(Label);
            if (nameLab) {
                nameLab.string = equipmentData?.name ?? "";
                nameLab.color = new Color(QualityColorArr[equipmentData?.quality] ?? "#FFFFFF");
            }
        });
    }

    bindBtn() {
        this.closeBtn.addComponent(zoomButton).onClick = this.clickCloseBtn.bind(this);
        this.node.on(Node.EventType.TOUCH_END, this.clickCloseBtn.bind(this));
        this.discardBtn.addComponent(zoomButton).onClick = this.clickDiscardBtn.bind(this);
        // 防止点击丢弃按钮时，事件冒泡触发页面背景的关闭逻辑。
        this.discardBtn.on(Node.EventType.TOUCH_END, this.stopEventPropagation, this);
    }

    /** 根据容器传入的物品 id 刷新容器的九个物品格子。 */
    private initContainer() {
        if (!this.itemPrefab) {
            console.warn("背包容器节点或物品预制体未配置");
            return;
        }

        const slots = this.getContainerSlots();
        for (let index = 0; index < slots.length; index++) {
            const slot = slots[index];
            const itemContainer = slot.getChildByName("content");
            ccTools.destroyAllChild(itemContainer);

            const itemId = this.itemData[index];
            if (!Number.isFinite(itemId) || itemId === -1) {
                continue;
            }

            const itemNode = instantiate(this.itemPrefab);
            itemNode.parent = itemContainer;
            itemNode.getComponent(itemController).initData(itemId);
        }
    }

    /** 根据背包物品及数量刷新背包格子。 */
    private initBackpack() {
        if (!this.itemPrefab) {
            return;
        }
        this.syncBackpackSlots();
        const slots = this.getBackpackSlots();
        for (let index = 0; index < slots.length; index++) {
            const itemContainer = slots[index].getChildByName("content");
            ccTools.destroyAllChild(itemContainer);

            const backpackItem = pData.backpackItems[index];
            if (!Array.isArray(backpackItem) || backpackItem.length < 2) {
                continue;
            }
            const [itemId, num] = backpackItem;

            const itemNode = instantiate(this.itemPrefab);
            itemNode.parent = itemContainer;
            itemNode.getComponent(itemController).initData(itemId, num);
        }
    }

    resetBackpack() {
        this.stopContainerItemReveal();
        this.itemData = [];
        this.revealedItemStates = null;
        this.setSourceContainer(null);
        this.hideAllSelect();
        this.syncBackpackSlots();
        for (const slot of [...this.getContainerSlots(), ...this.getBackpackSlots()]) {
            ccTools.destroyAllChild(slot.getChildByName("content"));
        }
        this.refreshBackpack();
    }

    private syncBackpackSlots() {
        const slots = this.getBackpackSlots();
        const slotCount = Math.max(20, pData.backpackItems.length);
        const slotTemplate = slots[0];
        if (!slotTemplate) {
            console.warn("背包缺少用于扩展的物品格子");
            return;
        }

        while (slots.length < slotCount) {
            const slot = instantiate(slotTemplate);
            ccTools.destroyAllChild(slot.getChildByName("content"));
            slot.getChildByName("select").active = false;
            this.backpackContainer.addChild(slot);
            slot.off(Node.EventType.TOUCH_END, this.clickBackpackSlot, this);
            slot.on(Node.EventType.TOUCH_END, this.clickBackpackSlot, this);
        }

        while (slots.length > slotCount) {
            const slot = slots[slots.length - 1];
            if (this.selectedBackpackSlot === slot) {
                this.selectedBackpackSlot = null;
                this.discardBtn.active = false;
            }
            slot.removeFromParent();
            slot.destroy();
        }

        this.backpackContainer.getComponent(Layout)?.updateLayout();
    }

    /** 根据背包物品重新计算并显示总价值与当前容量。 */
    refreshBackpack() {
        let backpackValue = 0;
        let backpackCapacity = 0;

        for (const [itemId, num] of pData.backpackItems) {
            const itemData = getItemDataByItemId(itemId);
            if (!itemData) {
                console.warn(`未找到背包物品配置，itemId: ${itemId}`);
                continue;
            }

            const itemNum = Math.max(0, Math.floor(num));
            backpackCapacity += (Number(itemData.capacity) || 0) * itemNum;
            if ("value" in itemData) {
                backpackValue += (Number(itemData.value) || 0) * itemNum;
            }
        }

        pData.backpackValue = backpackValue;
        pData.backpackCapacity = backpackCapacity;

        this.valueLab.string = ccTools.formatMonetaryNum(pData.backpackValue);
        this.capacityLab.string = `${pData.backpackCapacity}/${pData.maxBackpackCapacity}`;

        const maxCapacity = pData.maxBackpackCapacity;
        this.capacitySp.fillRange = maxCapacity > 0
            ? Math.min(1, Math.max(0, pData.backpackCapacity / maxCapacity))
            : 0;
    }

    /** 绑定容器格子的点击事件。 */
    private bindContainerSlots() {
        for (const slot of this.getContainerSlots()) {
            slot.on(Node.EventType.TOUCH_END, this.clickContainerSlot, this);
        }
    }

    /** 绑定背包格子的点击事件。 */
    private bindBackpackSlots() {
        for (const slot of this.getBackpackSlots()) {
            slot.off(Node.EventType.TOUCH_END, this.clickBackpackSlot, this);
            slot.on(Node.EventType.TOUCH_END, this.clickBackpackSlot, this);
        }
    }

    /** 获取容器的九个物品格子。 */
    private getContainerSlots(): Node[] {
        return this.container.getChildByName("content").children;
    }

    /** 获取背包的物品格子。 */
    private getBackpackSlots(): Node[] {
        return this.backpackContainer.children;
    }

    /** 点击容器格子；再次点击已选中的物品时尝试放入背包。 */
    private clickContainerSlot(event: EventTouch) {
        event.propagationStopped = true;

        const slot = event.currentTarget as Node;
        const slotIndex = this.getContainerSlots().indexOf(slot);
        if (this.revealedItemStates && !this.revealedItemStates[slotIndex]) {
            return;
        }
        const hasItem = slot.getChildByName("content").children.length > 0;
        if (!hasItem) {
            this.hideAllSelect();
            return;
        }

        if (this.selectedContainerSlot === slot) {
            this.moveContainerItemToBackpack(slot);
            return;
        }

        this.selectedContainerSlot = slot;
        this.selectedBackpackSlot = null;
        this.refreshSelect();
    }

    /** 点击背包格子；空格子会取消全部选中。 */
    private clickBackpackSlot(event: EventTouch) {
        event.propagationStopped = true;

        const slot = event.currentTarget as Node;
        const hasItem = slot.getChildByName("content").children.length > 0;
        if (!hasItem) {
            this.hideAllSelect();
            return;
        }

        this.selectedContainerSlot = null;
        this.selectedBackpackSlot = slot;
        this.refreshSelect();
    }

    /** 将选中的容器物品放入背包。 */
    private moveContainerItemToBackpack(slot: Node) {
        const slotIndex = this.getContainerSlots().indexOf(slot);
        const itemId = this.itemData[slotIndex];
        const itemData = getItemDataByItemId(itemId) as JsonItemData;
        if (!itemData) {
            return;
        }

        this.refreshBackpack();
        const itemCapacity = Number(itemData.capacity) || 0;
        if (pData.backpackCapacity + itemCapacity > pData.maxBackpackCapacity) {
            uiMgr.showTips("背包容量已满");
            return;
        }

        const backpackItem = pData.backpackItems.find((itemData) => itemData[0] === itemId);
        if (backpackItem) {
            backpackItem[1]++;
        } else {
            pData.backpackItems.push([itemId, 1]);
        }
        pData.unlockCollection(itemId);
        this.itemData[slotIndex] = -1;
        ccTools.destroyAllChild(slot.getChildByName("content"));
        this.initBackpack();
        this.refreshBackpack();
        this.hideAllSelect();
    }

    /** 刷新容器与背包格子的选中状态。 */
    private refreshSelect() {
        for (const slot of this.getContainerSlots()) {
            slot.getChildByName("select").active = slot === this.selectedContainerSlot;
        }
        for (const slot of this.getBackpackSlots()) {
            slot.getChildByName("select").active = slot === this.selectedBackpackSlot;
        }
        this.discardBtn.active = this.selectedBackpackSlot !== null;
    }

    /** 隐藏所有容器和背包格子的选中框。 */
    private hideAllSelect() {
        this.selectedContainerSlot = null;
        this.selectedBackpackSlot = null;
        this.refreshSelect();
    }

    /** 将容器内未完成加载的物品依次显示。 */
    private startContainerItemReveal() {
        if (!this.revealedItemStates) {
            return;
        }

        const slots = this.getContainerSlots();
        for (let index = 0; index < slots.length; index++) {
            const itemNode = slots[index].getChildByName("content").children[0];
            if (!itemNode) {
                continue;
            }

            const itemComp = itemNode.getComponent(itemController);
            if (this.revealedItemStates[index]) {
                itemComp.showNormal();
            } else {
                itemComp.showMask();
            }
        }

        this.isRevealingContainerItems = true;
        this.revealNextContainerItem(0);
    }

    /** 加载并显示指定索引之后的下一件容器物品。 */
    private revealNextContainerItem(startIndex: number) {
        if (!this.isRevealingContainerItems) {
            return;
        }

        const slots = this.getContainerSlots();
        for (let index = startIndex; index < slots.length; index++) {
            const itemId = this.itemData[index];
            if (!Number.isFinite(itemId) || itemId === -1 || this.revealedItemStates[index]) {
                continue;
            }

            const itemData = getItemDataByItemId(itemId) as JsonItemData;
            const itemNode = slots[index].getChildByName("content").children[0];
            const itemComp = itemNode?.getComponent(itemController);
            if (!itemData || !itemComp) {
                continue;
            }

            const circleCount = Math.max(1, (Number(itemData.quality) || 0) + 1);
            this.loadingItem = itemComp;
            itemComp.playMaskLoading(configData.loadCircleTime * circleCount, circleCount, () => {
                if (!this.isRevealingContainerItems) {
                    return;
                }

                this.revealedItemStates[index] = true;
                if (itemId >= 200001 && itemId <= 300000) {
                    audioMgr.playSceneEffect(itemData.quality === 3 || itemData.quality === 4
                        ? audioPath.getHighItem : audioPath.getLowItem);
                }
                this.loadingItem = null;
                this.revealNextContainerItem(index + 1);
            });
            return;
        }

        this.loadingItem = null;
        this.isRevealingContainerItems = false;
        if (this.sourceContainer?.isValid) this.sourceContainer.completeSearch();
    }

    /** 停止当前容器物品加载；未完成物品不会记录为已展示。 */
    private stopContainerItemReveal() {
        this.isRevealingContainerItems = false;
        this.loadingItem?.stopMaskLoading();
        this.loadingItem = null;
    }



    /** 阻止按钮点击冒泡到页面背景。 */
    private stopEventPropagation(event: EventTouch) {
        event.propagationStopped = true;
    }

    ///
    ///点击事件
    ///
    /**点击丢弃 */
    clickDiscardBtn() {
        if (!this.selectedBackpackSlot) {
            return;
        }

        const slotIndex = this.getBackpackSlots().indexOf(this.selectedBackpackSlot);
        const backpackItem = pData.backpackItems[slotIndex];
        if (slotIndex < 0 || !Array.isArray(backpackItem) || backpackItem.length < 2) {
            this.hideAllSelect();
            return;
        }

        backpackItem[1]--;
        if (backpackItem[1] <= 0) {
            pData.backpackItems.splice(slotIndex, 1);
        }
        this.hideAllSelect();
        this.initBackpack();
        this.refreshBackpack();
    }

    /**点击关闭 */
    clickCloseBtn() {
        this.onClose();
    }

    onClose() {
        uiMgr.closePage(UIPath.UIBackpack);
    }

    onUI_Close() {
        this.stopContainerItemReveal();
        this.setSourceContainer(null);
    }

    private setSourceContainer(container: containerController | null): void {
        if (this.sourceContainer === container) return;
        if (this.sourceContainer?.isValid) this.sourceContainer.onSearchClosed();
        this.sourceContainer = container;
        container?.onSearchOpened();
    }
}
