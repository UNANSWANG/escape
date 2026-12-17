import { _decorator, instantiate, Node, UITransform, Vec3 } from 'cc';
import { roleController, roleType, skill2RemainEvent } from './roleController';
import { uiMgr } from '../../manager/UIManager';
import { gm } from '../../manager/gm';
const { ccclass } = _decorator;

@ccclass('role5')
export class role5 extends roleController {
    roleType: roleType = roleType.heal;

    /**蝴蝶相对角色的跟随偏移，x 为后方距离（随朝向切换），y 为头顶高度。 */
    butterflyFollowOffset = new Vec3(60, 100, 0);

    /**蝴蝶跟随的响应时间（秒），越大延迟越明显，设为 0 则立即跟随。 */
    butterflyFollowDelay = 0.2;

    private butterflyNode: Node = null;
    private butterflyRemainTime = 0;
    private butterflyDuration = 0;
    private butterflyTickTime = 0;
    private butterflyHealPercent = 0;
    private butterflyShieldPercent = 0;
    private butterflyTargetPos = new Vec3();
    private butterflyNextPos = new Vec3();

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
            || !uiMgr.butterflyPrefab || !this.gameComp?.gameUINode?.activeInHierarchy) return false;
        const uiTransform = this.gameComp.gameUINode.getComponent(UITransform);
        const duration = Number(this.roleLevelData?.initiativeTime);
        if (!uiTransform || !Number.isFinite(duration) || duration <= 0) return false;
        let values: unknown;
        try {
            values = JSON.parse(this.roleLevelData?.initiativeValue ?? '[]');
        } catch {
            return false;
        }
        if (!Array.isArray(values) || values.length !== 2
            || !values.every(value => Number.isFinite(Number(value)))) return false;

        this.butterflyHealPercent = Math.max(0, Number(values[0])) / 100;
        this.butterflyShieldPercent = Math.max(0, Number(values[1])) / 100;
        this.butterflyRemainTime = duration;
        this.butterflyDuration = duration;
        this.butterflyTickTime = 0;
        this.butterflyNode = instantiate(uiMgr.butterflyPrefab);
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
        if (!this.butterflyNode) return;
        const uiNode = this.gameComp?.gameUINode;
        if (this.hp <= 0 || !this.butterflyNode.isValid || !uiNode?.activeInHierarchy) {
            this.finishButterfly();
            return;
        }
        if (gm.isGamePause || dt <= 0) return;
        const uiTransform = uiNode.getComponent(UITransform);
        if (!uiTransform) {
            this.finishButterfly();
            return;
        }

        const elapsed = Math.min(dt, this.butterflyRemainTime);
        this.getButterflyTargetPosition(uiTransform);
        const followRatio = this.butterflyFollowDelay > 0 ? 1 - Math.exp(-elapsed / this.butterflyFollowDelay) : 1;
        Vec3.lerp(this.butterflyNextPos, this.butterflyNode.position, this.butterflyTargetPos, followRatio);
        this.butterflyNode.setPosition(this.butterflyNextPos);
        this.butterflyTickTime += elapsed;
        this.butterflyRemainTime = Math.max(0, this.butterflyRemainTime - elapsed);
        while (this.butterflyTickTime >= 1 - 1e-6) {
            this.butterflyTickTime = Math.max(0, this.butterflyTickTime - 1);
            this.applyButterflyEffect();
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

    private applyButterflyEffect(): void {
        const healAmount = this.maxHp * this.butterflyHealPercent;
        const overflow = Math.max(0, healAmount * this.healingEffectScale - Math.max(0, this.maxHp - this.hp));
        this.heal(healAmount);
        this.restoreDefense(overflow * this.butterflyShieldPercent);
    }

    protected onDisable(): void {
        super.onDisable();
        this.finishButterfly();
    }

    playDeath(onComplete?: () => void) {
        this.finishButterfly();
        super.playDeath(onComplete);
    }

    private finishButterfly(): void {
        const wasActive = !!this.butterflyNode || this.butterflyRemainTime > 0;
        if (this.butterflyNode?.isValid) this.butterflyNode.destroy();
        this.butterflyNode = null;
        this.butterflyRemainTime = 0;
        this.butterflyTickTime = 0;
        if (wasActive) this.emitSkillProgress(skill2RemainEvent, 0, false, this.butterflyDuration);
    }
}
