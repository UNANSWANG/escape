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

    /**当前展示的限时礼包列表 */
    private gifts: LimitedGift[] = [];
    /**当前选中的礼包，也是领取和倒计时的对象 */
    private selectedGift: LimitedGift = null;
    /**是否正在观看礼包领取广告 */
    private isWatchingAd = false;

    protected onLoad(): void {
        this.bindBtn();
    }

    onUI_Open(preferredGift?: LimitedGift) {
        let anim = this.getComponent(Animation);
        anim.play();
        this.initData(preferredGift);
        if (this.gifts.length > 0) {
            // 返回前台时立即刷新，避免倒计时继续显示后台前的时间。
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

    /**重建礼包页签，优先保留仍可领取的选中项 */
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
        const selectedGift = gifts.includes(preferredGift)
            ? preferredGift
            : gifts.find(([giftId]) => giftId === preferredGift?.[0]);
        this.selectGift(selectedGift ?? gifts[0]);
    }

    /**切换礼包并刷新标题、描述、奖励和倒计时 */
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

        // 描述节点的两个子节点依次对应配置表中的 desc1 和 desc2。
        const [firstDescription, secondDescription] = this.descLayout.children;
        firstDescription.getComponent(Label).string = config?.desc1 ?? '';
        secondDescription.getComponent(Label).string = config?.desc2 ?? '';

        // 每日礼包 1、2、3 共用标题图，其余礼包按 ID 加载。
        const titleId = giftId >= 1 && giftId <= 3 ? 1 : giftId;
        this.title.spriteFrame = null;
        void ccTools.loadImg(this.title, imgPath.giftTitle + titleId);
        ccTools.destroyAllChild(this.rewardList);
        void this.showRewards(gift).catch(error => console.error('加载礼包奖励失败', error));
        this.updateTimeLabel();
    }

    /**加载并显示当前礼包的奖励 */
    private async showRewards(gift: LimitedGift) {
        const prefab = await uiMgr.preLoadPrefab(ItemPath.showItem);
        // 加载期间可能已关闭页面、切换礼包或完成同一批奖励的加载。
        if (!this.isValid || !this.node.activeInHierarchy || this.selectedGift !== gift
            || this.rewardList.children.length > 0) {
            return;
        }

        for (const [itemId, amount] of gift[2]) {
            const item = instantiate(prefab);
            this.rewardList.addChild(item);
            item.getComponent(showItemController).initData(itemId, amount);
        }
    }

    /**检查礼包是否过期，列表有变化时刷新页签 */
    private refreshCountdown() {
        const gifts = getActiveRegularGifts();
        if (gifts.length !== this.gifts.length || gifts.some((gift, index) => gift !== this.gifts[index])) {
            this.refreshTabs(gifts, this.selectedGift);
            return;
        }
        this.updateTimeLabel();
    }

    private updateTimeLabel() {
        if (!this.selectedGift) {
            return;
        }
        const remaining = this.selectedGift[1] - ccTimeTools.getTime();
        this.timeLab.string = `剩余时间：${ccTimeTools.formatHoursMinutesSeconds(remaining)}`;
    }

    /**发放奖励并移除已领取的礼包 */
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
        const rewardPageData = { rewardData: rewards, rewardsApplied: true };
        if (remainingGifts.length === 0) {
            // 关闭礼包会接续弹窗队列，先把奖励页加入队列。
            uiMgr.openQueuePage(UIPath.UIReward, rewardPageData);
            this.onClose();
            return;
        }
        this.refreshTabs(remainingGifts);
        void uiMgr.openPage(UIPath.UIReward, rewardPageData)
            .catch(error => console.error('打开奖励界面失败', error));
    }

    ///
    ///点击事件
    ///
    /**看完广告后领取点击时选中的礼包 */
    clickGetBtn() {
        if (this.isWatchingAd) {
            return;
        }
        const gift = this.selectedGift;
        if (!gift || !getActiveRegularGifts().includes(gift)) {
            this.refreshCountdown();
            return;
        }
        this.isWatchingAd = true;
        let isSettled = false;
        const finish = (isComplete: boolean) => {
            if (isSettled) {
                return;
            }
            isSettled = true;
            this.isWatchingAd = false;
            if (isComplete && this.isValid && this.node.activeInHierarchy) {
                this.claimGift(gift);
            }
        };
        videoMgr.watchVideo(13, () => finish(true), () => finish(false));
    }

    /**点击关闭 */
    clickCloseBtn() {
        this.onClose();
    }

    onClose() {
        uiMgr.closePage(UIPath.UIGift);
    }
}


