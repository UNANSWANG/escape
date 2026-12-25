import { _decorator, Animation, game, Game, Label, Node } from 'cc';
import { UIBase } from './UIBase';
import { roleShowController } from '../controller/role/roleShowController';
import { ccStorageTools } from '../extention/storageTools';
import { ccTimeTools } from '../extention/timeTools';
import { zoomButton } from '../extention/zoomButton';
import { giftConfig } from '../json/jsonGift';
import { roleConfig } from '../json/jsonRole';
import { getActiveStarterGift, LimitedGift, removeStarterGift } from '../manager/limitedGifts';
import { UIPath } from '../manager/pathConfig';
import { pData } from '../manager/playerData';
import { uiMgr } from '../manager/UIManager';
import { videoMgr } from '../manager/videoManager';
const { ccclass, property } = _decorator;

@ccclass('UINewbiePack')
export class UINewbiePack extends UIBase {
    @property(Node)
    closeBtn: Node;

    @property(Node)
    getBtn: Node;

    @property(Label)
    nameLab: Label;

    @property(Label)
    rewardNameLab: Label;

    @property(Label)
    timeLab: Label;

    @property(Node)
    descLayout: Node;

    /**当前展示的新手礼包存档记录 */
    private gift: LimitedGift = null;
    /**奖励角色的预览组件 */
    private rolePreview: roleShowController;
    /**是否正在观看领取广告 */
    private isWatchingAd = false;

    protected onLoad(): void {
        this.bindBtn();
        this.rolePreview = this.node.getChildByName('roleShow').getComponent(roleShowController);
        this.rolePreview.setShowEquipment(false);
    }

    onUI_Open(): void {
        // 礼包在排队期间可能已经过期，弹出时重新读取存档。
        const gift = getActiveStarterGift();
        if (!gift) {
            this.onClose();
            return;
        }
        this.gift = gift;
        const [giftId, , rewards] = gift;
        const [roleId] = rewards[0];
        const config = giftConfig.getGiftData(giftId);
        this.nameLab.string = config?.name ?? '';

        // 描述节点的两个子节点依次对应配置表中的 desc1 和 desc2。
        const [firstDescription, secondDescription] = this.descLayout.children;
        firstDescription.getComponent(Label).string = config?.desc1 ?? '';
        secondDescription.getComponent(Label).string = config?.desc2 ?? '';

        this.rewardNameLab.string = roleConfig.getRoleDataById(roleId)?.name ?? '';
        this.rolePreview.setPreviewRoleId(roleId);
        this.getComponent(Animation).play();
        this.refreshCountdown();
        game.on(Game.EVENT_SHOW, this.refreshCountdown, this);
        this.schedule(this.refreshCountdown, 1);
        videoMgr.SDKAdShow(13);
    }

    onUI_Close(): void {
        game.off(Game.EVENT_SHOW, this.refreshCountdown, this);
        this.unschedule(this.refreshCountdown);
        this.gift = null;
    }

    bindBtn() {
        this.closeBtn.addComponent(zoomButton).onClick = this.clickCloseBtn.bind(this);
        this.getBtn.addComponent(zoomButton).onClick = this.clickGetBtn.bind(this);
    }

    /**刷新剩余时间，礼包失效时关闭页面 */
    private refreshCountdown(): void {
        if (!this.gift || getActiveStarterGift() !== this.gift) {
            this.onClose();
            return;
        }
        const remaining = this.gift[1] - ccTimeTools.getTime();
        this.timeLab.string = `剩余时间：${ccTimeTools.formatHoursMinutesSeconds(remaining)}`;
    }

    /**解锁奖励角色并清空新手礼包存档 */
    private claimGift(gift: LimitedGift): void {
        if (getActiveStarterGift() !== gift) {
            this.onClose();
            return;
        }
        const roleId = gift[2][0][0];
        const claimed = ccStorageTools.batch(() => {
            if (!pData.unlockRole(roleId)) {
                return false;
            }
            removeStarterGift(gift);
            return true;
        });
        if (!claimed) {
            return;
        }

        // 已排队的礼包先弹出，角色商店随后打开。
        uiMgr.openQueuePage(UIPath.UIRoleStore, roleId);
        this.onClose();
    }

    ///
    ///点击事件
    ///
    /**看完广告后领取新手礼包 */
    clickGetBtn(): void {
        if (this.isWatchingAd) {
            return;
        }
        const gift = this.gift;
        if (!gift || getActiveStarterGift() !== gift) {
            this.onClose();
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
            if (isComplete && this.isValid && this.node.activeInHierarchy && this.gift === gift) {
                this.claimGift(gift);
            }
        };
        videoMgr.watchVideo(13, () => finish(true), () => finish(false));
    }

    /**点击关闭 */
    clickCloseBtn(): void {
        this.onClose();
    }

    onClose(): void {
        uiMgr.closePage(UIPath.UINewbiePack);
    }
}
