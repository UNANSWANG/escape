import { _decorator, Animation, game, Game, instantiate, Label, Layout, Node, Prefab, ScrollView } from 'cc';
import { UIBase } from './UIBase';
import { ItemPath, UIPath } from '../manager/pathConfig';
import { uiMgr } from '../manager/UIManager';
import { zoomButton } from '../extention/zoomButton';
import { ccTools } from '../extention/generalTools';
import { ccStorageTools } from '../extention/storageTools';
import { ccTimeTools } from '../extention/timeTools';
import { showItemController } from '../controller/showItemController';
import { roleShowController } from '../controller/role/roleShowController';
import { getActiveLimitedGifts, LimitedGift, removeLimitedGift, starterGiftId } from '../manager/limitedGifts';
import { giftConfig } from '../json/jsonGift';
import { pData } from '../manager/playerData';
import { videoMgr } from '../manager/videoManager';
const { ccclass, property } = _decorator;


@ccclass('UIGift')
export class UIGift extends UIBase {
    @property(Node)
    closeBtn: Node;

    @property(Label)
    nameLab: Label;

    @property(Label)
    timeLab: Label;

    @property(ScrollView)
    tabScrol: ScrollView;

    @property(Node)
    rewardList: Node;

    @property(Prefab)
    tabItem: Prefab;

    @property(Node)
    getBtn: Node;

    @property(Node)
    roleShow: Node;

    private gifts: LimitedGift[] = [];
    private selectedGift: LimitedGift = null;
    private rolePreview: roleShowController;
    private isWatchingAd = false;

    protected onLoad(): void {
        this.bindBtn();
        this.rolePreview = this.roleShow.getComponent(roleShowController);
        this.rolePreview.setShowEquipment(false);
    }

    onUI_Open(preferredGift?: LimitedGift) {
        let anim = this.getComponent(Animation);
        anim.play();
        this.initData(preferredGift);
        if (this.gifts.length > 0) {
            game.on(Game.EVENT_SHOW, this.refreshCountdown, this);
            this.schedule(this.refreshCountdown, 1);
            this.SDKAdReport();
        }
    }

    /**广告点上报 */
    SDKAdReport() {
        videoMgr.SDKAdShow(13);
    }

    onUI_Close() {
        game.off(Game.EVENT_SHOW, this.refreshCountdown, this);
        this.unschedule(this.refreshCountdown);
        this.selectedGift = null;
        this.gifts = [];
    }

    initData(preferredGift?: LimitedGift) {
        this.refreshTabs(getActiveLimitedGifts(), preferredGift);
    }

    bindBtn() {
        this.closeBtn.addComponent(zoomButton).onClick = this.clickCloseBtn.bind(this);
        this.getBtn.addComponent(zoomButton).onClick = this.clickGetBtn.bind(this);
    }

    private refreshTabs(gifts: LimitedGift[], preferredGift?: LimitedGift) {
        this.gifts = gifts;
        if (gifts.length === 0) {
            this.onClose();
            return;
        }
        const content = this.tabScrol.content;
        ccTools.destroyAllChild(content);
        for (const gift of gifts) {
            const tab = instantiate(this.tabItem);
            content.addChild(tab);
            tab.getChildByName('lab').getComponent(Label).string = giftConfig.getLimitedGiftData(gift[0])?.name ?? '';
            tab.addComponent(zoomButton).onClick = () => this.selectGift(gift);
        }
        content.getComponent(Layout)?.updateLayout();
        this.tabScrol.stopAutoScroll();
        this.tabScrol.scrollToTop(0);
        this.selectGift(gifts.includes(preferredGift) ? preferredGift : gifts[0]);
    }

    private selectGift(gift: LimitedGift) {
        this.selectedGift = gift;
        const [giftId, , rewards] = gift;
        this.tabScrol.content.children.forEach((tab, index) => {
            const selected = this.gifts[index] === gift;
            tab.getChildByName('normal').active = !selected;
            tab.getChildByName('select').active = selected;
        });
        this.nameLab.string = giftConfig.getLimitedGiftData(giftId)?.name ?? '';
        const isRoleGift = giftId === starterGiftId;
        if (isRoleGift) this.rolePreview.setPreviewRoleId(rewards[0][0]);
        this.roleShow.active = isRoleGift;
        this.rewardList.active = !isRoleGift;
        ccTools.destroyAllChild(this.rewardList);
        if (!isRoleGift) {
            void this.showRewards(gift).catch(error => console.error('加载礼包奖励失败', error));
        }
        this.updateTimeLabel();
    }

    private async showRewards(gift: LimitedGift) {
        const prefab = await uiMgr.preLoadPrefab(ItemPath.showItem);
        if (!this.isValid || !this.node.activeInHierarchy || this.selectedGift !== gift
            || this.rewardList.children.length > 0) return;
        for (const [itemId, amount] of gift[2]) {
            const item = instantiate(prefab);
            this.rewardList.addChild(item);
            item.getComponent(showItemController).initData(itemId, amount);
        }
    }

    private refreshCountdown() {
        const gifts = getActiveLimitedGifts();
        if (gifts.length !== this.gifts.length) {
            this.refreshTabs(gifts, this.selectedGift);
            return;
        }
        this.updateTimeLabel();
    }

    private updateTimeLabel() {
        if (!this.selectedGift) return;
        const remaining = this.selectedGift[1] - ccTimeTools.getTime();
        this.timeLab.string = `倒计时：${ccTimeTools.formatHoursMinutesSeconds(remaining)}`;
    }

    clickGetBtn() {
        if (this.isWatchingAd) return;
        const gift = this.selectedGift;
        if (!gift || !getActiveLimitedGifts().includes(gift)) {
            this.refreshCountdown();
            return;
        }
        this.isWatchingAd = true;
        let isSettled = false;
        const finish = (isComplete: boolean) => {
            if (isSettled) return;
            isSettled = true;
            this.isWatchingAd = false;
            if (isComplete && this.isValid && this.node.activeInHierarchy) this.claimGift(gift);
        };
        videoMgr.watchVideo(13, () => finish(true), () => finish(false));
    }

    private claimGift(gift: LimitedGift) {
        if (!getActiveLimitedGifts().includes(gift)) {
            this.refreshCountdown();
            return;
        }
        const [giftId, , rewards] = gift;
        const isRoleGift = giftId === starterGiftId;
        const roleId = isRoleGift ? rewards[0][0] : undefined;
        const claimed = ccStorageTools.batch(() => {
            if (isRoleGift) {
                if (!pData.unlockRole(roleId)) return false;
            } else {
                pData.applyRewards(rewards);
            }
            removeLimitedGift(gift);
            return true;
        });
        if (!claimed) return;
        if (isRoleGift) {
            this.onClose();
            void uiMgr.openPage(UIPath.UIRoleStore, roleId)
                .catch(error => console.error('打开角色商店失败', error));
            return;
        }
        this.refreshTabs(getActiveLimitedGifts());
        void uiMgr.openPage(UIPath.UIReward, { rewardData: rewards, rewardsApplied: true })
            .catch(error => console.error('打开奖励界面失败', error));
    }

    clickCloseBtn() {
        this.onClose();
    }

    onClose() {
        uiMgr.closePage(UIPath.UIGift);
    }
}


