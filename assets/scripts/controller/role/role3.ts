import { _decorator, Color, instantiate, Node, Rect, Sprite, UITransform, Vec3 } from 'cc';
import { roleAnimName, roleController, roleType } from './roleController';
import { uiMgr } from '../../manager/UIManager';
import { ccTools } from '../../extention/generalTools';
import { audioPath, imgPath } from '../../manager/pathConfig';
import { audioMgr } from '../../manager/audioManager';
import { gm } from '../../manager/gm';
import { enemyMgr, EnemyTarget } from '../../manager/enemyManager';
import { playerMgr } from '../../manager/playerManager';
import { poolMgr } from '../../manager/poolManager';
import { bulletExplosionController } from '../bulletExplosionController';
import { skillRangeLineController } from '../indicator/skillRangeLineController';
import { skillRangeRoleController } from '../indicator/skillRangeRoleController';
import { configData } from '../../manager/configData';
const { ccclass } = _decorator;

export const grenadeStateEvent = 'role3-grenade-state';

@ccclass('role3')
export class role3 extends roleController {
    roleType: roleType = roleType.advance;

    /** 翻滚移速倍率和动画播放倍率可调整。 */
    skill1TimeScale = 1.5;
    skill1SpeedScale = 3;
    skill1Cooldown = 15;
    private isRolling = false;
    private rollMoveSpeed = 0;
    private grenadeState: 'idle' | 'aiming' | 'flying' | 'armed' = 'idle';
    private rangeBottom: Node = null;
    private rangeCircle: Node = null;
    private grenade: Node = null;
    private aimOffset = new Vec3();
    private flightStart = new Vec3();
    private flightTarget = new Vec3();
    private flightPosition = new Vec3();
    private readonly aimTarget = new Vec3();
    private readonly aimWorldPosition = new Vec3();
    private readonly explosionBounds = new Rect();
    private flightElapsed = 0;
    private flightDuration = 0;
    private flightHeight = 100;
    private throwRange = 0;
    private damageRange = 0;
    private grenadeDamage = 0;
    private detonateDuration = 0;
    private detonateRemaining = 0;
    private grenadeProgressElapsed = 0;
    private isGrenadeBlinkRed = false;
    private explosionCandidates: EnemyTarget[] = [];

    get isGrenadeAiming() { return this.grenadeState === 'aiming'; }
    get isGrenadeArmed() { return this.grenadeState === 'armed'; }

    initData(): void {
        this.skill1Cooldown = this.roleLevelData?.passiveCd ?? 15;
        this.skill2Cooldown = this.roleLevelData?.initiativeCd ?? 50;
    }

    get isMoveDirectionLocked() { return this.isRolling; }

    get moveSpeed() {
        return this.isRolling ? this.rollMoveSpeed : this.baseMoveSpeed;
    }

    /** 翻滚期间锁定移动方向，临时播放 skill2 动画，后续资源替换为 skill1。 */
    useSkill1() {
        if (gm.isGamePause || this.hp <= 0 || this.isRolling || this.isSkillCooling(1) || !this.roleAnim?.skeletonData) return false;
        if (!this.isAI && !this.gameComp?.hasMoveDirectionInput()) {
            uiMgr.showTips('需要先移动');
            return false;
        }
        const entry = this.roleAnim.setAnimation(0, roleAnimName.useSkill1, false);
        if (!entry) return false;

        this.rollMoveSpeed = this.baseMoveSpeed * this.skill1SpeedScale;
        this.isRolling = true;
        entry.timeScale = this.skill1TimeScale;
        this.curRoleAnimName = roleAnimName.useSkill1;
        this.roleAnim.setTrackCompleteListener(entry, () => this.finishRoll());
        this.startSkillCooldown(1);
        return true;
    }

    /** 键盘与 AI 使用默认落点投掷；落地后再次释放引爆。触摸使用独立瞄准流程。 */
    useSkill2() {
        if (gm.isGamePause || this.hp <= 0) return false;
        if (this.isGrenadeArmed) {
            this.detonateGrenade();
            return true;
        }
        if (!this.beginGrenadeAim(false)) return false;
        return this.confirmGrenadeThrow();
    }

    /** 数值依次为投掷半径、伤害半径、固定伤害、落地后的二次释放秒数。 */
    beginGrenadeAim(showRange = true): boolean {
        if (gm.isGamePause || this.hp <= 0 || this.grenadeState !== 'idle' || this.isSkillCooling(2)
            || !this.bottomEffectNode?.activeInHierarchy || !this.node.parent?.getComponent(UITransform)
            || showRange && (!uiMgr.roleSkillRangeBottomPrefab || !uiMgr.roleSkillRangeCirclePrefab)
            || !uiMgr.gameSpriteItemPrefab) return false;
        let values: number[];
        try { values = JSON.parse(this.roleLevelData?.initiativeValue ?? '[]'); } catch { return false; }
        if (!Array.isArray(values) || values.length < 4 || !values.every(value => Number.isFinite(Number(value)))) return false;
        [this.throwRange, this.damageRange, this.grenadeDamage, this.detonateDuration] = values.map(Number);
        if (this.throwRange <= 0 || this.damageRange <= 0 || this.grenadeDamage < 0 || this.detonateDuration < 0) return false;
        this.grenadeState = 'aiming';
        if (showRange) this.createAimNodes();
        this.initGrenadeAimPosition();
        return true;
    }

    private createAimNodes(): void {
        this.rangeBottom = instantiate(uiMgr.roleSkillRangeBottomPrefab);
        this.rangeCircle = instantiate(uiMgr.roleSkillRangeCirclePrefab);
        this.bottomEffectNode.addChild(this.rangeBottom);
        this.bottomEffectNode.addChild(this.rangeCircle);
        for (const [node, radius] of [[this.rangeBottom, this.throwRange], [this.rangeCircle, this.damageRange]] as [Node, number][]) {
            node.layer = this.bottomEffectNode.layer;
            node.setPosition(0, 0, 0);
            const sprite = node.getComponent(Sprite);
            if (sprite) sprite.sizeMode = Sprite.SizeMode.CUSTOM;
            node.getComponent(UITransform)?.setContentSize(radius * 2, radius * 2);
            const rangeColor = new Color(configData.roleRangeColor[0]);
            if (sprite) sprite.color = rangeColor;
            node.getComponent(skillRangeLineController)?.init(rangeColor);
            node.getComponent(skillRangeRoleController)?.init(radius);
        }
    }

    /** 每次展开重新选择范围内最近的敌人，否则沿当前移动方向投至最远处，静止时选脚底。 */
    private initGrenadeAimPosition(): void {
        this.aimOffset.set(0, 0, 0);
        const parent = this.node.parent.getComponent(UITransform);
        const origin = this.node.position;
        const targets = this.isAI ? [playerMgr.playerComp] : enemyMgr.allEnemies;
        let closestDistance = this.throwRange * this.throwRange;
        let foundTarget = false;
        for (const target of targets) {
            if (!target?.node?.isValid || !target.node.activeInHierarchy || target.hp <= 0
                || target === this || target.node === this.node) continue;
            const pos = parent.convertToNodeSpaceAR(target.node.worldPosition);
            const dx = pos.x - origin.x;
            const dy = pos.y - origin.y;
            const distance = dx * dx + dy * dy;
            if (distance > closestDistance) continue;
            closestDistance = distance;
            this.aimOffset.set(dx, dy, 0);
            foundTarget = true;
        }
        if (!foundTarget && !this.isAI && this.gameComp?.getMoveDirection(this.aimOffset)) {
            const length = Math.sqrt(this.aimOffset.x ** 2 + this.aimOffset.y ** 2);
            this.aimOffset.set(this.aimOffset.x / length * this.throwRange,
                this.aimOffset.y / length * this.throwRange, 0);
        }
        this.refreshAimCircle();
    }

    /** 同步投掷落点的默认 / 取消样式。 */
    setGrenadeAimCancelled(isCancelled: boolean): void {
        this.rangeBottom?.getComponent(skillRangeLineController)?.setColor(
            new Color(configData.roleRangeColor[isCancelled ? 1 : 0]));
        this.rangeCircle?.getComponent(skillRangeRoleController)?.setForbidden(isCancelled);
    }

    updateGrenadeAim(x: number, y: number): void {
        if (!this.isGrenadeAiming) return;
        const scale = this.throwRange / Math.max(1, Math.sqrt(x * x + y * y));
        this.aimOffset.set(x * scale, y * scale, 0);
        this.refreshAimCircle();
    }

    /** 以地图坐标计算落点，再转换到挂点，避免角色朝向镜像反转瞄准方向。 */
    private refreshAimCircle(): void {
        if (!this.rangeCircle?.isValid || !this.node.parent?.isValid) return;
        const parent = this.node.parent.getComponent(UITransform);
        const target = this.aimTarget.set(this.node.position.x + this.aimOffset.x, this.node.position.y + this.aimOffset.y, this.node.position.z);
        parent.convertToWorldSpaceAR(target, this.aimWorldPosition);
        this.rangeCircle.setWorldPosition(this.aimWorldPosition);
    }

    confirmGrenadeThrow(): boolean {
        if (!this.isGrenadeAiming) return false;
        if (gm.isGamePause || this.hp <= 0 || !this.node.parent?.activeInHierarchy) {
            this.cancelGrenadeAim();
            return false;
        }
        this.flightStart.set(this.node.position);
        this.flightTarget.set(this.flightStart.x + this.aimOffset.x, this.flightStart.y + this.aimOffset.y, this.flightStart.z);
        this.clearAimNodes();
        this.grenade = poolMgr.getGameSpriteNode(uiMgr.gameSpriteItemPrefab);
        this.node.parent.addChild(this.grenade);
        this.grenade.layer = this.node.layer;
        this.grenade.setPosition(this.flightStart);
        const sprite = this.grenade.getComponent(Sprite);
        if (sprite) {
            sprite.sizeMode = Sprite.SizeMode.RAW;
            sprite.color = new Color('#FFFFFF');
            void ccTools.loadImg(sprite, imgPath.handMine);
        }
        this.flightElapsed = 0;
        const distance = Vec3.distance(this.flightStart, this.flightTarget);
        this.flightDuration = distance / configData.throwFlightSpeed;
        this.flightHeight = Math.max(60, distance * 0.4);
        this.grenadeState = 'flying';
        this.emitGrenadeState();
        this.interruptDrugUse();
        return true;
    }

    cancelGrenadeAim(): void {
        if (!this.isGrenadeAiming) return;
        this.clearAimNodes();
        this.grenadeState = 'idle';
        this.emitGrenadeState();
    }

    protected update(dt: number): void {
        super.update(dt);
        if (this.hp <= 0) {
            if (this.grenadeState !== 'idle') this.clearGrenade();
            return;
        }
        if (gm.isGamePause || dt <= 0) return;
        if (this.grenadeState === 'flying' && this.grenade?.isValid) {
            this.flightElapsed = Math.min(this.flightDuration, this.flightElapsed + dt);
            const t = this.flightDuration > 0 ? this.flightElapsed / this.flightDuration : 1;
            Vec3.lerp(this.flightPosition, this.flightStart, this.flightTarget, t);
            this.flightPosition.y += 4 * this.flightHeight * t * (1 - t);
            this.grenade.setPosition(this.flightPosition);
            this.grenade.angle = -360 * configData.throwRotationsPerSecond * this.flightElapsed;
            if (t >= 1) {
                const bottom = this.gameComp?.gameUIBottom;
                if (bottom?.activeInHierarchy) {
                    this.grenade.setParent(bottom, true);
                    this.grenade.layer = bottom.layer;
                }
                this.grenadeState = 'armed';
                this.detonateRemaining = this.detonateDuration;
                this.emitGrenadeState();
                // AI 落地立即引爆；玩家仍可在二段释放时间内手动引爆。
                if (this.isAI || this.detonateRemaining <= 0) this.detonateGrenade();
                else this.schedule(this.blinkGrenade, 0.3);
            }
        } else if (this.isGrenadeArmed) {
            this.detonateRemaining = Math.max(0, this.detonateRemaining - dt);
            if (this.detonateRemaining <= 1e-6) this.detonateGrenade();
            else if (this.isPlayer) {
                this.grenadeProgressElapsed += dt;
                if (this.grenadeProgressElapsed >= 1 / 30) this.emitGrenadeState();
            }
        }
    }

    protected lateUpdate(dt: number): void {
        super.lateUpdate(dt);
        if (this.isGrenadeAiming) this.refreshAimCircle();
    }

    private blinkGrenade(): void {
        if (!this.isGrenadeArmed || !this.grenade?.isValid) {
            this.unschedule(this.blinkGrenade);
            return;
        }
        if (gm.isGamePause) return;
        const sprite = this.grenade.getComponent(Sprite);
        if (!sprite) return;
        this.isGrenadeBlinkRed = !this.isGrenadeBlinkRed;
        sprite.color = new Color(this.isGrenadeBlinkRed ? '#F15454' : '#FFFFFF');
    }

    private detonateGrenade(): void {
        if (!this.isGrenadeArmed || !this.grenade?.isValid) return;
        const center = this.grenade.worldPosition.clone();
        const parent = this.node.parent ?? this.grenade.parent;
        audioMgr.playSkillEffect(audioPath.bombExplosion);
        // 配置使用地图单位，伤害检测转换为与 hitArea 一致的世界单位。
        const radius = this.damageRange * Math.abs(parent.worldScale.x);
        if (this.isAI) this.damageGrenadeTarget(playerMgr.playerComp, center, radius);
        else {
            this.explosionBounds.set(center.x - radius, center.y - radius, radius * 2, radius * 2);
            enemyMgr.queryEnemies(this.explosionBounds, this.explosionCandidates);
            for (const target of this.explosionCandidates) {
                if (this.hp <= 0 || !this.isGrenadeArmed) break;
                this.damageGrenadeTarget(target, center, radius);
            }
            this.explosionCandidates.length = 0;
        }
        if (this.hp <= 0 || !this.isGrenadeArmed || !parent?.isValid) return;
        if (uiMgr.bulletExplosionPrefab) {
            const effect = poolMgr.getBulletExplosionNode(uiMgr.bulletExplosionPrefab);
            parent.addChild(effect);
            effect.setWorldPosition(center);
            effect.getComponent(bulletExplosionController)?.play(1);
        }
        this.clearGrenade();
        this.startSkillCooldown(2);
    }

    private damageGrenadeTarget(target: EnemyTarget, center: Vec3, radius: number): void {
        if (!target || target === this || !target.node?.activeInHierarchy || target.hp <= 0 || !target.hitArea?.isValid) return;
        const bounds = target.hitArea.getBoundingBoxToWorld();
        const dx = center.x - Math.max(bounds.xMin, Math.min(center.x, bounds.xMax));
        const dy = center.y - Math.max(bounds.yMin, Math.min(center.y, bounds.yMax));
        if (dx * dx + dy * dy <= radius * radius) target.takeDamage(this.grenadeDamage, this);
    }

    private emitGrenadeState(): void {
        this.grenadeProgressElapsed = 0;
        if (!this.isPlayer) return;
        this.node.emit(grenadeStateEvent, this.grenadeState, this.detonateRemaining, this.detonateDuration);
    }

    private clearAimNodes(): void {
        if (this.rangeBottom?.isValid) this.rangeBottom.destroy();
        if (this.rangeCircle?.isValid) this.rangeCircle.destroy();
        this.rangeBottom = null;
        this.rangeCircle = null;
    }

    private clearGrenade(): void {
        this.unschedule(this.blinkGrenade);
        this.isGrenadeBlinkRed = false;
        const wasActive = this.grenadeState !== 'idle';
        this.clearAimNodes();
        if (this.grenade?.isValid) {
            const sprite = this.grenade.getComponent(Sprite);
            if (sprite) ccTools.cancelAssetLoad(sprite);
            poolMgr.putGameSpriteNode(this.grenade);
        }
        this.grenade = null;
        this.grenadeState = 'idle';
        this.detonateRemaining = 0;
        if (wasActive) this.emitGrenadeState();
    }

    protected onDisable(): void {
        super.onDisable();
        this.finishRoll();
        this.clearGrenade();
    }

    playDeath(onComplete?: () => void) {
        this.finishRoll();
        this.clearGrenade();
        super.playDeath(onComplete);
    }

    private finishRoll(): void {
        if (!this.isRolling) return;
        this.isRolling = false;
        this.rollMoveSpeed = 0;
        this.curRoleAnimName = '';
        if (this.hp > 0 && this.node.activeInHierarchy) {
            this.playRoleAnim(roleAnimName.idle, true);
        }
    }
}
