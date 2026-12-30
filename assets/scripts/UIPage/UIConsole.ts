import { _decorator, Component, Node, Animation, Toggle, EditBox } from 'cc';
import { UIBase } from './UIBase';
import { UIPath } from '../manager/pathConfig';
import { uiMgr } from '../manager/UIManager';
import { zoomButton } from '../extention/zoomButton';
import { gm } from '../manager/gm';
import { GameEvent, gmConfig, SaveKey } from '../manager/configData';
import { pData } from '../manager/playerData';
import { ccStorageTools } from '../extention/storageTools';
import { videoMgr } from '../manager/videoManager';
import { weaponsConfig } from '../json/jsonWeapons';
import { equipmentConfig } from '../json/jsonEquipment';
import { itemConfig } from '../json/jsonItem';
import { rankConfig } from '../json/jsonRank';
import { giftConfig, GiftType } from '../json/jsonGift';
import { grantConsoleGift } from '../manager/limitedGifts';
const { ccclass, property } = _decorator;


@ccclass('UIConsole')
export class UIConsole extends UIBase {
    @property(Node)
    closeBtn: Node;

    @property(EditBox)
    itemEditBox: EditBox;

    @property(Node)
    itemBtn: Node;

    @property(Node)
    fullSkinBtn: Node;

    @property(Node)
    addAllWeaponBtn: Node;

    @property(Node)
    addAllEquipBtn: Node;

    @property(Node)
    addAllItemBtn: Node;

    @property(Node)
    addPlayerMonetaryBtn: Node;

    @property(Toggle)
    adToggle: Toggle;

    @property(Node)
    maxRankBtn: Node;

    @property(Node)
    addRankBtn: Node;

    @property(Node)
    clearRankBtn: Node;

    @property(Node)
    guideBtn: Node;

    @property(Toggle)
    excelToggle: Toggle;

    @property(EditBox)
    giftEditBox: EditBox;

    @property(Node)
    getGiftBtn: Node;


    protected onLoad(): void {
        this.bindBtn();
    }

    onUI_Open() {
        let anim = this.getComponent(Animation);
        anim.play();
        this.initData();
    }

    initData() {
        this.refreshToggle();
    }

    bindBtn() {
        this.closeBtn.addComponent(zoomButton).onClick = this.clickCloseBtn.bind(this);
        this.itemBtn.addComponent(zoomButton).onClick = this.clickItemBtn.bind(this);
        this.fullSkinBtn.addComponent(zoomButton).onClick = this.clickFullSkinBtn.bind(this);
        this.addPlayerMonetaryBtn.addComponent(zoomButton).onClick = this.clickAddPlayerMonetaryBtn.bind(this);
        this.adToggle.node.on(Toggle.EventType.TOGGLE, this.clickAdToggle, this);
        this.excelToggle.node.on(Toggle.EventType.TOGGLE, this.clickExcelToggle, this);
        this.addAllWeaponBtn.addComponent(zoomButton).onClick = this.clickAddWeaponBtn.bind(this);
        this.addAllEquipBtn.addComponent(zoomButton).onClick = this.clickAddEquipBtn.bind(this);
        this.addAllItemBtn.addComponent(zoomButton).onClick = this.clickAddItemBtn.bind(this);
        this.maxRankBtn.addComponent(zoomButton).onClick = this.clickMaxRankBtn.bind(this);
        this.addRankBtn.addComponent(zoomButton).onClick = this.clickAddRankBtn.bind(this);
        this.clearRankBtn.addComponent(zoomButton).onClick = this.clickClearRankBtn.bind(this);
        this.guideBtn.addComponent(zoomButton).onClick = this.clickGuideBtn.bind(this);
        this.getGiftBtn.addComponent(zoomButton).onClick = this.clickGetGiftBtn.bind(this);
    }

    /**刷新只攻击玩家自身开关 */
    refreshToggle() {
        this.adToggle.setIsCheckedWithoutNotify(gmConfig.isFreeAd);
        this.refreshTogglePosition(this.adToggle);
        this.excelToggle.setIsCheckedWithoutNotify(ccStorageTools.getNumberData(SaveKey.useLocalTable) === 1);
        this.refreshTogglePosition(this.excelToggle);
    }

    /**刷新开关滑块位置 */
    refreshTogglePosition(toggle) {
        const toggleNode = toggle.node.getChildByName('toggle');
        if (!toggleNode) {
            return;
        }

        toggleNode.setPosition(toggle.isChecked ? 40 : -40, 0, 0);
    }



    /** 将表格中的 itemId 组装成奖励数据并打开奖励界面。 */
    private openTableRewards(tableData: Array<{ itemId: number }>) {
        const rewardData: number[][] = tableData
            .filter((itemData) => Number.isInteger(itemData?.itemId) && itemData.itemId >= 0)
            .map((itemData) => [itemData.itemId, 99]);
        if (rewardData.length === 0) return;
        uiMgr.openPage(UIPath.UIReward, { rewardData });
    }

    ///
    ///点击事件
    ///
    clickItemBtn() {
        const values = this.itemEditBox.string.split(',');
        const rewardData: number[][] = [];
        for (let index = 0; index + 1 < values.length; index += 2) {
            const itemIdText = values[index].trim();
            const quantityText = values[index + 1].trim();
            if (!itemIdText || !quantityText) continue;

            const itemId = Number(itemIdText);
            const quantity = Number(quantityText);
            if (!Number.isSafeInteger(itemId) || itemId < 0 ||
                !Number.isSafeInteger(quantity) || quantity <= 0) continue;

            rewardData.push([itemId, quantity]);
        }
        if (rewardData.length === 0) {
            uiMgr.showTips('请输入有效的物品ID和数量');
            return;
        }
        uiMgr.openPage(UIPath.UIReward, { rewardData });
    }

    /**点击增加武器 */
    clickAddWeaponBtn() {
        this.openTableRewards(weaponsConfig.getAllData().slice(1));
    }

    /**点击增加装备 */
    clickAddEquipBtn() {
        this.openTableRewards(equipmentConfig.getAllData().slice(1));
    }

    /**点击增加物品 */
    clickAddItemBtn() {
        const collectionItems = itemConfig.getCollectionBookData();
        this.openTableRewards(collectionItems);
    }

    /**点击提升到表内最高段位，已超过最高段位时保持不变。 */
    clickMaxRankBtn() {
        const maxRank = (rankConfig.tableData ?? []).reduce((maxId, row) => Math.max(maxId, row.id), 0);
        if (pData.rank >= maxRank) {
            uiMgr.showTips('已达到最高段位');
            return;
        }

        pData.rank = maxRank;
        ccStorageTools.setData(SaveKey.rank, pData.rank);
        pData.checkMapUnlocks();
        pData.checkRoleRankUnlocks();
        gm.Event.emit(GameEvent.refreshRank);
        uiMgr.showTips('段位提升完成');
    }

    clickAddRankBtn() {
        if (pData.rank >= rankConfig.maxRank) {
            pData.fixRankScore(500);
            uiMgr.showTips('段位积分已增加500');
            return;
        }
        ccStorageTools.batch(() => {
            pData.rank++;
            ccStorageTools.setData(SaveKey.rank, pData.rank);
            pData.checkMapUnlocks();
            pData.checkRoleRankUnlocks();
        });
        gm.Event.emit(GameEvent.refreshRank);
        uiMgr.showTips('段位已增加一级');
    }

    clickClearRankBtn() {
        pData.resetRank();
        uiMgr.showTips('段位和地图已重置');
    }

    clickGuideBtn() {
        pData.resetGameGuide();
        uiMgr.showTips('引导已重置');
    }

    /**按输入的礼包 ID 发放礼包并打开领取界面 */
    clickGetGiftBtn() {
        const giftIdText = this.giftEditBox.string.trim();
        const giftId = Number(giftIdText);
        if (!/^\d+$/.test(giftIdText) || !Number.isSafeInteger(giftId)) {
            uiMgr.showTips('请输入有效的礼包 ID');
            return;
        }

        const config = giftConfig.getGiftData(giftId);
        if (!config) {
            uiMgr.showTips('找不到该礼包 ID');
            return;
        }

        const gift = grantConsoleGift(config);
        if (!gift) {
            uiMgr.showTips('该礼包配置无效');
            return;
        }
        const page = config.type === GiftType.Starter ? UIPath.UINewbiePack : UIPath.UIGift;
        uiMgr.openQueuePage(page, gift);
    }

    /**点击全皮肤 */
    clickFullSkinBtn() {
        gm.Event.emit(GameEvent.fullSkin);
    }

    /**点击增加玩家货币 */
    clickAddPlayerMonetaryBtn() {
        pData.fixMoney(10000000);
        uiMgr.showTips('增加完成');
    }

    clickExcelToggle() {
        ccStorageTools.setData(SaveKey.useLocalTable, this.excelToggle.isChecked ? 1 : 0);
        this.refreshTogglePosition(this.excelToggle);
        uiMgr.showTips('表格读取设置已保存，重启游戏后生效');
    }

    /**点击广告开关 */
    clickAdToggle() {
        gmConfig.isFreeAd = this.adToggle?.isChecked;
        this.refreshTogglePosition(this.adToggle);
        ccStorageTools.setData(SaveKey.isFreeAd, gmConfig.isFreeAd ? 1 : 0);
    }

    /**点击关闭 */
    clickCloseBtn() {
        this.onClose();
    }

    onClose() {
        uiMgr.closePage(UIPath.UIConsole);
    }
}


