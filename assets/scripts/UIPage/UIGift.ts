import { _decorator, Animation, game, Game, instantiate, Label, Layout, Node, Prefab, ScrollView, Sprite } from 'cc';
import { UIBase } from './UIBase';
import { imgPath, ItemPath, UIPath } from '../manager/pathConfig';
import { uiMgr } from '../manager/UIManager';
import { zoomButton } from '../extention/zoomButton';
import { ccTools } from '../extention/generalTools';
import { ccStorageTools } from '../extention/storageTools';
import { ccTimeTools } from '../extention/timeTools';
import { showItemController } from '../controller/showItemController';
import { getActiveRegularGifts, LimitedGift, removeLimitedGift } from '../manager/limitedGifts';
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
    descLayout: Node;

    @property(Sprite)
    title: Sprite;

    private gifts: LimitedGift[] = [];
    private selectedGift: LimitedGift = null;
    private isWatchingAd = false;

    protected onLoad(): void {
        this.bindBtn();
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
        this.refreshTabs(getActiveRegularGifts(), preferredGift);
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
            tab.getChildByName('lab').getComponent(Label).string = giftConfig.getGiftData(gift[0])?.name ?? '';
            tab.addComponent(zoomButton).onClick = () => this.selectGift(gift);
        }
        content.getComponent(Layout)?.updateLayout();
        this.tabScrol.stopAutoScroll();
        this.tabScrol.scrollToTop(0);
        this.selectGift(gifts.includes(preferredGift) ? preferredGift : gifts[0]);
    }

    private selectGift(gift: LimitedGift) {
        this.selectedGift = gift;
        const [giftId] = gift;
        this.tabScrol.content.children.forEach((tab, index) => {
            const selected = this.gifts[index] === gift;
            tab.getChildByName('normal').active = !selected;
            tab.getChildByName('select').active = selected;
        });
        const config = giftConfig.getGiftData(giftId);
        this.nameLab.string = config?.name ?? '';
        const [firstDescription, secondDescription] = this.descLayout.children;
        firstDescription.getComponent(Label).string = config?.desc1 ?? '';
        secondDescription.getComponent(Label).string = config?.desc2 ?? '';
        const titleId = giftId >= 1 && giftId <= 3 ? 1 : giftId;
        this.title.spriteFrame = null;
        void ccTools.loadImg(this.title, imgPath.giftTitle + titleId);
        ccTools.destroyAllChild(this.rewardList);
        void this.showRewards(gift).catch(error => console.error('加载礼包奖励失败', error));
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
        const gifts = getActiveRegularGifts();
        if (gifts.length !== this.gifts.length || gifts.some((gift, index) => gift !== this.gifts[index])) {
            this.refreshTabs(gifts, this.selectedGift);
            return;
        }
        this.updateTimeLabel();
    }

    private updateTimeLabel() {
        if (!this.selectedGift) return;
        const remaining = this.selectedGift[1] - ccTimeTools.getTime();
        this.timeLab.string = `剩余时间：${ccTimeTools.formatHoursMinutesSeconds(remaining)}`;
    }

    clickGetBtn() {
        if (this.isWatchingAd) return;
        const gift = this.selectedGift;
        if (!gift || !getActiveRegularGifts().includes(gift)) {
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
        if (!getActiveRegularGifts().includes(gift)) {
            this.refreshCountdown();
            return;
        }
        const [, , rewards] = gift;
        ccStorageTools.batch(() => {
            pData.applyRewards(rewards);
            removeLimitedGift(gift);
        });
        const remainingGifts = getActiveRegularGifts();
        const rewardData = { rewardData: rewards, rewardsApplied: true };
        if (remainingGifts.length === 0) {
            uiMgr.openQueuePage(UIPath.UIReward, rewardData);
            this.onClose();
            return;
        }
        this.refreshTabs(remainingGifts);
        void uiMgr.openPage(UIPath.UIReward, rewardData)
            .catch(error => console.error('打开奖励界面失败', error));
    }

    clickCloseBtn() {
        this.onClose();
    }

    onClose() {
        uiMgr.closePage(UIPath.UIGift);
    }
}


