import { _decorator, instantiate, Node, sp, UITransform, Vec3 } from 'cc';
import { roleController, roleType, skill2RemainEvent } from './roleController';
import { uiMgr } from '../../manager/UIManager';
import { gm } from '../../manager/gm';
import { audioPath } from '../../manager/pathConfig';
import { audioMgr } from '../../manager/audioManager';
const { ccclass } = _decorator;

interface ButterflyEffect {
    healPercent: number;
    shieldPercent: number;
}

@ccclass('role5')
export class role5 extends roleController {
    roleType: roleType = roleType.heal;

    /**蝴蝶相对角色的跟随偏移，x 为后方距离（随朝向切换），y 为头顶高度。 */
    butterflyFollowOffset = new Vec3(60, 100, 0);

    /**蝴蝶跟随的响应时间（秒），越大延迟越明显，设为 0 则立即跟随。 */
    butterflyFollowDelay = 0.2;

    /**dust 在 topEffectNode 局部坐标系中的飞行速度，单位为坐标单位/秒。 */
    dustMoveSpeed = 150;

    private butterflyNode: Node = null;
    private butterflyAnim: Node = null;
    private butterflyFacing = 1;
    private butterflyRemainTime = 0;
    private butterflyDuration = 0;
    private butterflyTickTime = 0;
    private butterflyEffect: ButterflyEffect = null;
    private butterflyTargetPos = new Vec3();
    private butterflyNextPos = new Vec3();
    private dustFlights: { node: Node; effect: ButterflyEffect }[] = [];
    private dustTargetPos = new Vec3();
    private dustNextPos = new Vec3();
    private bloodSkeleton: sp.Skeleton = null;

    initData(): void {
        super.initData();
        const cooldown = Number(this.roleLevelData?.initiativeCd);
        this.skill2Cooldown = Number.isFinite(cooldown) ? Math.max(0, cooldown) : 0;
    }

    useDrug(useTime: number, healPercent: number, complete?: () => void) {
        const value = Number(this.roleLevelData?.passiveValue);
        const reduction = Number.isFinite(value) ? Math.max(0, Math.min(100, value)) / 100 : 0;
        return super.useDrug(useTime * (1 - reduction), healPercent, complete);
    }

    useSkill2(): boolean {
        if (gm.isGamePause || this.hp <= 0 || this.butterflyNode || this.isSkillCooling(2)
            || !uiMgr.butterflyPrefab || !uiMgr.dustPrefab || !this.gameComp?.gameUINode?.activeInHierarchy
            || !this.topEffectNode?.activeInHierarchy) return false;
        const uiTransform = this.gameComp.gameUINode.getComponent(UITransform);
        const duration = Number(this.roleLevelData?.initiativeTime);
        if (!uiTransform || !this.topEffectNode.getComponent(UITransform)
            || !Number.isFinite(duration) || duration <= 0) return false;
        let values: unknown;
        try {
            values = JSON.parse(this.roleLevelData?.initiativeValue ?? '[]');
        } catch {
            return false;
        }
        if (!Array.isArray(values) || values.length !== 2
            || !values.every(value => Number.isFinite(Number(value)))) return false;

        this.butterflyEffect = {
            healPercent: Math.max(0, Number(values[0])) / 100,
            shieldPercent: Math.max(0, Number(values[1])) / 100,
        };
        this.butterflyRemainTime = duration;
        this.butterflyDuration = duration;
        this.butterflyTickTime = 0;
        this.butterflyNode = instantiate(uiMgr.butterflyPrefab);
        this.butterflyAnim = this.butterflyNode.getChildByName('anim');
        this.butterflyFacing = 1;
        this.gameComp.gameUINode.addChild(this.butterflyNode);
        this.butterflyNode.layer = this.gameComp.gameUINode.layer;
        this.getButterflyTargetPosition(uiTransform);
        this.butterflyNode.setPosition(this.butterflyTargetPos);
        this.startSkillCooldown(2);
        this.emitSkillProgress(skill2RemainEvent, duration, true, duration);
        return true;
    }

    protected lateUpdate(dt: number): void {
        super.lateUpdate(dt);
        if (this.bloodSkeleton?.node.active) this.bloodSkeleton.timeScale = gm.isGamePause ? 0 : 4;
        if (!this.butterflyNode && !this.dustFlights.length) return;
        const uiNode = this.gameComp?.gameUINode;
        const uiTransform = uiNode?.getComponent(UITransform);
        const topEffectTransform = this.topEffectNode?.getComponent(UITransform);
        if (this.hp <= 0 || !uiNode?.activeInHierarchy || !uiTransform
            || !this.topEffectNode?.activeInHierarchy || !topEffectTransform) {
            this.clearSkillEffects();
            return;
        }
        if (gm.isGamePause || dt <= 0) return;
        this.updateDustFlights(dt, topEffectTransform);
        if (!this.butterflyNode) return;
        if (!this.butterflyNode.isValid) {
            this.finishButterfly();
            return;
        }

        const elapsed = Math.min(dt, this.butterflyRemainTime);
        this.getButterflyTargetPosition(uiTransform);
        const followRatio = this.butterflyFollowDelay > 0 ? 1 - Math.exp(-elapsed / this.butterflyFollowDelay) : 1;
        const position = this.butterflyNode.position;
        Vec3.lerp(this.butterflyNextPos, position, this.butterflyTargetPos, followRatio);
        const moveX = this.butterflyNextPos.x - position.x;
        // 忽略跟随逐渐停稳时的微小位移。
        const isTurning = this.butterflyFacing === 1 ? moveX > 0.001 : moveX < -0.001;
        if (isTurning && this.butterflyAnim?.isValid) {
            this.butterflyFacing = -this.butterflyFacing;
            const { y, z } = this.butterflyAnim.scale;
            this.butterflyAnim.setScale(this.butterflyFacing, y, z);
        }
        this.butterflyNode.setPosition(this.butterflyNextPos);
        this.butterflyTickTime += elapsed;
        this.butterflyRemainTime = Math.max(0, this.butterflyRemainTime - elapsed);
        while (this.butterflyTickTime >= 1 - 1e-6) {
            this.butterflyTickTime = Math.max(0, this.butterflyTickTime - 1);
            this.launchDust();
        }
        if (this.butterflyRemainTime <= 1e-6) this.finishButterfly();
        else this.emitSkillProgress(skill2RemainEvent, this.butterflyRemainTime, true, this.butterflyDuration);
    }

    private getButterflyTargetPosition(uiTransform: UITransform): void {
        uiTransform.convertToNodeSpaceAR(this.node.worldPosition, this.butterflyTargetPos);
        const facingRight = this.roleAnim?.node?.scale.x < 0;
        this.butterflyTargetPos.x += this.butterflyFollowOffset.x * (facingRight ? -1 : 1);
        this.butterflyTargetPos.y += this.butterflyFollowOffset.y;
        this.butterflyTargetPos.z += this.butterflyFollowOffset.z;
    }

    private launchDust(): void {
        const dust = instantiate(uiMgr.dustPrefab);
        dust.layer = this.topEffectNode.layer;
        this.topEffectNode.addChild(dust);
        dust.setWorldPosition(this.butterflyNode.worldPosition);
        this.dustFlights.push({ node: dust, effect: this.butterflyEffect });
    }

    private updateDustFlights(dt: number, topEffectTransform: UITransform): void {
        if (!this.dustFlights.length) return;
        topEffectTransform.convertToNodeSpaceAR(this.node.worldPosition, this.dustTargetPos);
        this.dustTargetPos.y += 40;
        const moveDistance = this.dustMoveSpeed * dt;

        for (let i = this.dustFlights.length - 1; i >= 0; i--) {
            const { node, effect } = this.dustFlights[i];
            if (!node.isValid) {
                this.dustFlights.splice(i, 1);
                continue;
            }
            const distance = Vec3.distance(node.position, this.dustTargetPos);
            if (distance > moveDistance) {
                Vec3.lerp(this.dustNextPos, node.position, this.dustTargetPos, moveDistance / distance);
                node.setPosition(this.dustNextPos);
                continue;
            }
            node.setPosition(this.dustTargetPos);
            this.dustFlights.splice(i, 1);
            node.destroy();
            this.applyButterflyEffect(effect);
        }
    }

    private applyButterflyEffect(effect: ButterflyEffect): void {
        const healAmount = this.maxHp * effect.healPercent;
        const overflow = Math.max(0, healAmount * this.healingEffectScale - Math.max(0, this.maxHp - this.hp));
        this.heal(healAmount);
        this.restoreDefense(overflow * effect.shieldPercent);
        audioMgr.playSkillEffect(audioPath.butterflyHeal);
        this.playBloodEffect();
    }

    private playBloodEffect(): void {
        if (!this.topEffectNode?.activeInHierarchy || !uiMgr.bloodSkeletonData || !uiMgr.gameSpineItemPrefab) return;
        if (!this.bloodSkeleton?.isValid) {
            const node = instantiate(uiMgr.gameSpineItemPrefab);
            const skeleton = node.getComponent(sp.Skeleton);
            if (!skeleton) {
                node.destroy();
                return;
            }
            node.active = false;
            node.layer = this.topEffectNode.layer;
            node.setPosition(0, 23, 0);
            node.setScale(1.5, 1.5, 1.5);
            this.topEffectNode.addChild(node);
            skeleton.premultipliedAlpha = false;
            skeleton.skeletonData = uiMgr.bloodSkeletonData;
            this.bloodSkeleton = skeleton;
        }

        const skeleton = this.bloodSkeleton;
        skeleton.node.active = true;
        skeleton.timeScale = 4;
        skeleton.clearTrack(0);
        const entry = skeleton.setAnimation(0, 'animation', false);
        if (entry) {
            skeleton.setTrackCompleteListener(entry, () => {
                if (skeleton.isValid && skeleton.getCurrent(0) === entry) skeleton.node.active = false;
            });
        } else {
            skeleton.node.active = false;
        }
    }

    protected onDisable(): void {
        super.onDisable();
        this.clearSkillEffects();
    }

    playDeath(onComplete?: () => void) {
        this.clearSkillEffects();
        super.playDeath(onComplete);
    }

    private clearSkillEffects(): void {
        this.finishButterfly();
        for (const { node } of this.dustFlights) {
            if (node.isValid) node.destroy();
        }
        this.dustFlights.length = 0;
        if (this.bloodSkeleton?.isValid) this.bloodSkeleton.node.destroy();
        this.bloodSkeleton = null;
    }

    private finishButterfly(): void {
        const wasActive = !!this.butterflyNode || this.butterflyRemainTime > 0;
        if (this.butterflyNode?.isValid) this.butterflyNode.destroy();
        this.butterflyNode = null;
        this.butterflyAnim = null;
        this.butterflyRemainTime = 0;
        this.butterflyTickTime = 0;
        if (wasActive) this.emitSkillProgress(skill2RemainEvent, 0, false, this.butterflyDuration);
    }
}
