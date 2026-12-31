import { _decorator, UIOpacity, UITransform } from 'cc';
import { GameEvent } from '../../manager/configData';
import { enemyMgr } from '../../manager/enemyManager';
import { gm } from '../../manager/gm';
import { playerMgr } from '../../manager/playerManager';
import type { UIGame } from '../../UIPage/UIGame';
import { BossAnimName, bossBaseController } from './bossBaseController';
const { ccclass } = _decorator;

export interface SkullStats {
    attack: number;
    hp: number;
    speed: number;
    attackDistance: number;
    attackInterval: number;
    lifetime: number;
}

@ccclass('skullController')
export class skullController extends bossBaseController {
    id = -1;
    protected skillCount = 0;
    private remainingLifetime = 0;
    private ready = false;
    /** 供战斗层复用的透明度组件和房间检测范围。 */
    perspectiveOpacity: UIOpacity = null;
    shelterCollider: UITransform = null;

    protected onLoad(): void {
        gm.Event?.on(GameEvent.gamePause, this.syncPause, this);
        gm.Event?.on(GameEvent.gameResume, this.syncPause, this);
    }

    initSummon(game: UIGame, stats: SkullStats, onReady: () => void): void {
        this.cacheCombatNodes();
        this.gameComp = game;
        this.perspectiveOpacity = this.node.getComponent(UIOpacity);
        this.shelterCollider = this.moveCollider ?? this.node.getComponent(UITransform);
        this.hp = this.maxHp = stats.hp;
        this.moveSpeed = stats.speed;
        this.attackDamage = stats.attack;
        this.attackDistance = stats.attackDistance;
        this.attackInterval = stats.attackInterval;
        this.remainingLifetime = stats.lifetime;
        this.refreshHp();
        this.syncPause();
        this.gameComp.registerSkullPerspective(this);

        const finishShow = () => {
            if (!this.node.isValid || this.ready) return;
            this.ready = true;
            this.playAnimation(BossAnimName.idle);
            enemyMgr.addSummonedSkull(this);
            onReady();
        };
        const entry = this.playAnimation('show', false);
        if (entry) this.roleAnim.setTrackCompleteListener(entry, finishShow);
        else finishShow();
    }

    protected update(dt: number): void {
        if (gm.isGamePause || !this.ready || this.hp <= 0) return;
        this.remainingLifetime -= dt;
        if (this.remainingLifetime <= 0) {
            this.despawn();
            return;
        }
        this.updateAttackCooldown(dt);
        const player = playerMgr.playerComp;
        if (player?.node?.isValid && player.node.activeInHierarchy && player.hp > 0) {
            this.chasePlayer(player.node.worldPosition, dt);
        } else if (!this.isAttacking) {
            this.playAnimation(BossAnimName.idle);
        }
    }

    takeDamage(damage: number, source?: unknown, _isReflected = false): boolean {
        if (!this.ready || this.hp <= 0 || !Number.isFinite(damage) || damage <= 0) return false;
        const actualDamage = Math.min(this.hp, damage);
        this.hp -= actualDamage;
        this.refreshHp();
        this.gameComp.showDamageFloat(this.node, actualDamage);
        if (this.hp <= 0) {
            this.gameComp.notifyEnemyDefeated(source);
            this.despawn();
        }
        return true;
    }

    refreshHp(): void {
        const percent = this.hpPercent;
        if (this.hpBar) this.hpBar.fillRange = percent;
        if (this.baseHp) this.baseHp.fillRange = percent;
    }

    private despawn(): void {
        this.hp = 0;
        enemyMgr.removeSummonedSkull(this);
        if (this.hpNode) this.hpNode.active = false;
        const entry = this.playAnimation(BossAnimName.die, false);
        if (entry) this.roleAnim.setTrackCompleteListener(entry, () => this.node.destroy());
        else this.node.destroy();
    }

    private syncPause(): void {
        if (this.roleAnim) this.roleAnim.paused = gm.isGamePause;
    }

    protected onDisable(): void {}

    protected onDestroy(): void {
        gm.Event?.off(GameEvent.gamePause, this.syncPause, this);
        gm.Event?.off(GameEvent.gameResume, this.syncPause, this);
        this.gameComp?.unregisterSkullPerspective(this);
        enemyMgr.removeSummonedSkull(this);
    }
}
