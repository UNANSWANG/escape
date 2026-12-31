import { _decorator, Node, Rect, sp, tween, Tween, UIOpacity, UITransform, Vec3 } from 'cc';
import { commonConfig } from '../json/jsonCommon';
import type { JsonContainerData } from '../json/jsonContainer';
import { configData, GameEvent } from '../manager/configData';
import { gm } from '../manager/gm';
import { containerController } from './containerController';
const { ccclass } = _decorator;

@ccclass('airdropController')
export class airdropController extends containerController {
    private dropAnim: sp.Skeleton = null;
    private area: UITransform = null;
    private ready = false;
    private fadeTween: Tween<UIOpacity> = null;

    get requiresUnlock(): boolean { return false; }

    onSearchOpened(): void {
        this.unschedule(this.disappear);
    }

    onSearchClosed(): void {
        this.unschedule(this.disappear);
        const delay = commonConfig.getValueNumber('airdropDisappearTime');
        this.scheduleOnce(this.disappear, Number.isFinite(delay) && delay >= 0 ? delay : 10);
    }

    private disappear(): void {
        this.ready = false;
        const opacity = this.getComponent(UIOpacity);
        if (!opacity) {
            this.node.destroy();
            return;
        }
        this.fadeTween = tween(opacity).to(0.5, { opacity: 0 }).call(() => {
            this.fadeTween = null;
            this.node.destroy();
        }).start();
    }

    getDisplayData() {
        const [name, fontColor] = configData.airdropConfig;
        return { name, fontColor };
    }

    getInteractionBounds(out = new Rect()): Rect | null {
        if (!this.ready) return null;
        const area = this.area;
        out.set(-area.anchorX * area.width, -area.anchorY * area.height, area.width, area.height);
        out.transformMat4(area.node.worldMatrix);
        return out;
    }

    startDelivery(screenTop: number, target: Vec3, containerData: JsonContainerData, containerList: Node): boolean {
        const anim = this.node.getChildByName('anim')?.getComponent(sp.Skeleton);
        const area = this.node.getChildByName('area')?.getComponent(UITransform);
        if (!area || !anim || ['animation', 'animation2', 'animation3'].some(name => !anim.findAnimation(name))) return false;

        this.dropAnim = anim;
        this.area = area;
        this.containerType = containerData.type;
        this.getItemData(containerData);
        gm.Event.on(GameEvent.gamePause, this.syncPause, this);
        gm.Event.on(GameEvent.gameResume, this.syncPause, this);

        const margin = area.height * Math.abs(area.node.worldScale.y);
        this.node.setWorldPosition(target.x, Math.max(screenTop, target.y) + margin, target.z);
        const fall = anim.setAnimation(0, 'animation', true);
        tween(this.node).to(fall.animation.duration, { worldPosition: target }, { easing: 'quadIn' }).call(() => {
            this.node.setParent(containerList, true);
            const landing = anim.setAnimation(0, 'animation2', false);
            anim.setTrackCompleteListener(landing, () => {
                anim.setAnimation(0, 'animation3', true);
                this.ready = true;
            });
        }).start();
        return true;
    }

    private syncPause(): void {
        this.dropAnim.paused = gm.isGamePause;
        if (gm.isGamePause) Tween.pauseAllByTarget(this.node);
        else Tween.resumeAllByTarget(this.node);
    }

    protected onDestroy(): void {
        gm.Event.off(GameEvent.gamePause, this.syncPause, this);
        gm.Event.off(GameEvent.gameResume, this.syncPause, this);
        Tween.stopAllByTarget(this.node);
        this.fadeTween?.stop();
        super.onDestroy();
    }
}
