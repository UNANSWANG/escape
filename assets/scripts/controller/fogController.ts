import { _decorator, Animation, Component, UITransform } from 'cc';
import { gm } from '../manager/gm';
import { playerMgr } from '../manager/playerManager';
import { enemyMgr } from '../manager/enemyManager';
import { smokeMgr } from '../manager/smokeManager';
import { GameEvent } from '../manager/configData';
const { ccclass } = _decorator;

/** 每团烟雾仅在玩家首次进入时清除一次小兵和 AI 的锁定。 */
@ccclass('fogController')
export class fogController extends Component {
    private phase: 'idle' | 'starting' | 'active' | 'ending' = 'idle';
    private animation: Animation = null;
    private remaining = 0;
    private used = false;
    private area: UITransform = null;
    private readonly checkPlayer = () => this.checkPlayerInside();

    protected onEnable(): void {
        gm.Event.on(GameEvent.gamePause, this.pauseAnimation, this);
        gm.Event.on(GameEvent.gameResume, this.resumeAnimation, this);
    }

    private pauseAnimation(): void {
        this.animation?.pause();
    }

    private resumeAnimation(): void {
        if (!gm.isGamePause && this.phase !== 'idle') this.animation?.resume();
    }

    init(duration: number): void {
        this.removeEffect();
        this.remaining = duration;
        this.used = false;
        this.area = this.node.getChildByName('area')?.getComponent(UITransform) ?? null;
        this.animation = this.node.getChildByName('anim')?.getComponent(Animation) ?? null;
        if (!this.animation || this.animation.clips.length < 3
            || this.animation.clips.slice(0, 3).some(clip => !clip)) {
            this.node.destroy();
            return;
        }
        this.animation.stop();
        this.animation.off(Animation.EventType.FINISHED, this.onAnimationFinished, this);
        this.animation.on(Animation.EventType.FINISHED, this.onAnimationFinished, this);
        this.phase = 'starting';
        this.playClip(0);
    }

    /** 按 Clips 顺序播放，播放模式使用动画资源配置。 */
    private playClip(index: number): void {
        const clip = this.animation.clips[index];
        this.animation.play(clip.name);
        if (gm.isGamePause) this.animation.pause();
    }

    private onAnimationFinished(): void {
        if (this.phase === 'starting') {
            this.phase = 'active';
            this.playClip(1);
            smokeMgr.areas.set(this.checkPlayer, this.area);
            smokeMgr.invalidate();
            // 开始生效时玩家已在范围内，也视为首次进入。
            void smokeMgr.isPlayerHidden;
        } else if (this.phase === 'ending') {
            this.phase = 'idle';
            this.node.destroy();
        }
    }

    protected update(dt: number): void {
        if (gm.isGamePause || dt <= 0 || this.phase !== 'active') return;
        this.remaining = Math.max(0, this.remaining - dt);
        if (this.remaining <= 0) {
            this.phase = 'ending';
            this.removeEffect();
            this.playClip(2);
            return;
        }
        void smokeMgr.isPlayerHidden;
    }

    private removeEffect(): void {
        if (smokeMgr.areas.delete(this.checkPlayer)) smokeMgr.invalidate();
    }

    protected onDisable(): void {
        gm.Event.off(GameEvent.gamePause, this.pauseAnimation, this);
        gm.Event.off(GameEvent.gameResume, this.resumeAnimation, this);
        this.phase = 'idle';
        this.removeEffect();
        this.animation?.off(Animation.EventType.FINISHED, this.onAnimationFinished, this);
        this.animation?.stop();
        this.animation = null;
        this.area = null;
    }

    private checkPlayerInside(): boolean {
        if (this.phase !== 'active' || this.remaining <= 0 || !this.node?.activeInHierarchy || !this.area?.isValid) return false;
        const player = playerMgr.playerComp;
        if (!player?.node?.activeInHierarchy || player.hp <= 0 || !player.hitArea?.isValid) return false;
        if (!this.area.getBoundingBoxToWorld().intersects(player.hitArea.getBoundingBoxToWorld())) return false;
        if (this.used) return true;
        this.used = true;
        // Boss 不在这两个名单内，不会清除其追击。
        for (const soldier of enemyMgr.soldiersArr) {
            if (soldier?.node?.activeInHierarchy && soldier.hp > 0) soldier.clearPlayerLock();
        }
        for (const ai of enemyMgr.aiRoles) {
            if (ai?.node?.activeInHierarchy && ai.hp > 0) ai.clearPlayerLock();
        }
        return true;
    }
}
