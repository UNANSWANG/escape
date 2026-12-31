import { _decorator, Node, Rect, sp, tween, Tween, UIOpacity, UITransform, Vec3 } from 'cc';
import { commonConfig } from '../json/jsonCommon';
import type { JsonContainerData } from '../json/jsonContainer';
import { audioMgr } from '../manager/audioManager';
import { configData, GameEvent } from '../manager/configData';
import { gm } from '../manager/gm';
import { audioPath } from '../manager/pathConfig';
import { containerController } from './containerController';
const { ccclass } = _decorator;

@ccclass('airdropController')
export class airdropController extends containerController {
    private helicopter: Node = null;
    private helicopterAnim: sp.Skeleton = null;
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

    startDelivery(helicopter: Node, target: Vec3, containerData: JsonContainerData,
        offscreenX: (side: -1 | 1) => number, flyTime: number, containerList: Node): boolean {
        const helicopterAnim = helicopter.getComponentInChildren(sp.Skeleton);
        const showPos = helicopter.getChildByName('showPos');
        const endPos = helicopter.getChildByName('endPos');
        const dropAnim = this.node.getChildByName('anim')?.getComponent(sp.Skeleton);
        const area = this.node.getChildByName('area')?.getComponent(UITransform);
        if (!showPos || !endPos || !area || !helicopterAnim || !dropAnim
            || ['idle', 'open', 'idle2', 'close'].some(name => !helicopterAnim.findAnimation(name))
            || ['animation', 'animation2', 'animation3'].some(name => !dropAnim.findAnimation(name))) return false;

        this.helicopter = helicopter;
        this.helicopterAnim = helicopterAnim;
        this.dropAnim = dropAnim;
        this.area = area;
        dropAnim.node.active = false;
        gm.Event.on(GameEvent.gamePause, this.syncPause, this);
        gm.Event.on(GameEvent.gameResume, this.syncPause, this);

        const hover = helicopter.worldPosition.clone().add(target).subtract(endPos.worldPosition);
        helicopter.setWorldPosition(Math.max(offscreenX(1), hover.x + 800), hover.y, hover.z);
        audioMgr.playSceneLoop(helicopter, audioPath.helicopter);
        helicopterAnim.setAnimation(0, 'idle', true);
        tween(helicopter).to(flyTime, { worldPosition: hover }, { easing: 'sineOut' }).call(() => {
            const opening = helicopterAnim.setAnimation(0, 'open', false);
            helicopterAnim.setTrackCompleteListener(opening, () => {
                helicopterAnim.setAnimation(0, 'idle2', true);
                this.dropCrate(showPos.worldPosition, target, containerData, containerList);
                const closing = helicopterAnim.addAnimation(0, 'close', false, 0);
                helicopterAnim.setTrackCompleteListener(closing, () => {
                    helicopterAnim.setAnimation(0, 'idle', true);
                    const exit = hover.clone();
                    exit.x = Math.min(offscreenX(-1), hover.x - 800);
                    tween(helicopter).to(flyTime, { worldPosition: exit }, { easing: 'sineIn' })
                        .call(() => this.removeHelicopter()).start();
                });
            });
        }).start();
        return true;
    }

    private dropCrate(origin: Readonly<Vec3>, target: Vec3, containerData: JsonContainerData, containerList: Node): void {
        this.containerType = containerData.type;
        this.getItemData(containerData);
        this.node.setWorldPosition(origin);
        const anim = this.dropAnim;
        anim.node.active = true;
        const fall = anim.setAnimation(0, 'animation', true);
        tween(this.node).to(fall.animation.duration, { worldPosition: target }, { easing: 'quadIn' }).call(() => {
            this.node.setParent(containerList, true);
            const landing = anim.setAnimation(0, 'animation2', false);
            anim.setTrackCompleteListener(landing, () => {
                anim.setAnimation(0, 'animation3', true);
                this.ready = true;
            });
        }).start();
    }

    private syncPause(): void {
        const paused = gm.isGamePause;
        for (const anim of [this.helicopterAnim, this.dropAnim]) {
            if (anim?.isValid) anim.paused = paused;
        }
        for (const node of [this.helicopter, this.node]) {
            if (!node?.isValid) continue;
            if (paused) Tween.pauseAllByTarget(node);
            else Tween.resumeAllByTarget(node);
        }
    }

    private removeHelicopter(): void {
        if (this.helicopter?.isValid) {
            Tween.stopAllByTarget(this.helicopter);
            audioMgr.stopSceneLoop(this.helicopter);
            this.helicopter.destroy();
        }
        this.helicopter = null;
        this.helicopterAnim = null;
    }

    protected onDestroy(): void {
        gm.Event.off(GameEvent.gamePause, this.syncPause, this);
        gm.Event.off(GameEvent.gameResume, this.syncPause, this);
        Tween.stopAllByTarget(this.node);
        this.fadeTween?.stop();
        this.removeHelicopter();
        super.onDestroy();
    }
}
