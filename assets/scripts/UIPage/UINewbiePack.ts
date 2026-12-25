import { _decorator, Animation, game, Game, Label, Node } from 'cc';
import { UIBase } from './UIBase';
import { roleShowController } from '../controller/role/roleShowController';
import { ccStorageTools } from '../extention/storageTools';
import { ccTimeTools } from '../extention/timeTools';
import { zoomButton } from '../extention/zoomButton';
import { giftConfig } from '../json/jsonGift';
import { roleConfig } from '../json/jsonRole';
import { getActiveStarterGift, LimitedGift, removeLimitedGift } from '../manager/limitedGifts';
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

    private gift: LimitedGift = null;
    private rolePreview: roleShowController;
    private isWatchingAd = false;

    protected onLoad(): void {
        this.closeBtn.addComponent(zoomButton).onClick = this.close.bind(this);
        this.getBtn.addComponent(zoomButton).onClick = this.clickGetBtn.bind(this);
        this.rolePreview = this.node.getChildByName('roleShow').getComponent(roleShowController);
        this.rolePreview.setShowEquipment(false);
    }

    onUI_Open(): void {
        const gift = getActiveStarterGift();
        if (!gift) {
            this.close();
            return;
        }
        this.gift = gift;
        const [giftId, , [[roleId]]] = gift;
        this.nameLab.string = giftConfig.getGiftData(giftId)?.name ?? '';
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

    private refreshCountdown(): void {
        if (!this.gift || getActiveStarterGift() !== this.gift) {
            this.close();
            return;
        }
        const remaining = this.gift[1] - ccTimeTools.getTime();
        this.timeLab.string = `剩余时间：${ccTimeTools.formatHoursMinutesSeconds(remaining)}`;
    }

    private clickGetBtn(): void {
        if (this.isWatchingAd) return;
        const gift = this.gift;
        if (!gift || getActiveStarterGift() !== gift) {
            this.close();
            return;
        }
        this.isWatchingAd = true;
        let isSettled = false;
        const finish = (isComplete: boolean) => {
            if (isSettled) return;
            isSettled = true;
            this.isWatchingAd = false;
            if (isComplete && this.isValid && this.node.activeInHierarchy && this.gift === gift) {
                this.claimGift(gift);
            }
        };
        videoMgr.watchVideo(13, () => finish(true), () => finish(false));
    }

    private claimGift(gift: LimitedGift): void {
        if (getActiveStarterGift() !== gift) {
            this.close();
            return;
        }
        const roleId = gift[2][0][0];
        const claimed = ccStorageTools.batch(() => {
            if (!pData.unlockRole(roleId)) return false;
            removeLimitedGift(gift);
            return true;
        });
        if (!claimed) return;
        this.close();
        void uiMgr.openPage(UIPath.UIRoleStore, roleId)
            .catch(error => console.error('打开角色商店失败', error));
    }

    private close(): void {
        uiMgr.closePage(UIPath.UINewbiePack);
    }
}
