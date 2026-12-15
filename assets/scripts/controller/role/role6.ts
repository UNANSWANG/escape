import { _decorator } from 'cc';
import { roleController, roleType, skill2RemainEvent } from './roleController';
import type { EnemyTarget } from '../../manager/enemyManager';
import { gm } from '../../manager/gm';
const { ccclass } = _decorator;

@ccclass('role6')
export class role6 extends roleController {
    roleType: roleType = roleType.shield;

    /**当前剩余抵挡次数，每次有效攻击消耗一次。 */
    passiveBlockCount = 0;
    /**恢复剩余无伤时间（秒），满次数时为 0，不倒计时。 */
    passiveRecoverRemainTime = 0;
    /**被动抵挡次数上限。 */
    private passiveMaxBlockCount = 0;
    /**恢复全部次数所需连续无伤时间（秒）。 */
    private passiveRecoverDuration = 0;
    /**主动技能剩余时间（秒）。 */
    private armorRemainTime = 0;
    private armorDuration = 0;
    /**主动技能每次伤害扣减的固定数值。 */
    private armorDamageReduction = 0;
    /**按实际生命损失计算的反伤倍率。 */
    private armorReflectRatio = 0;

    initData(): void {
        super.initData();
        this.finishArmor();
        const count = Number(this.roleLevelData?.passiveValue);
        this.passiveMaxBlockCount = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
        this.passiveBlockCount = this.passiveMaxBlockCount;
        const recoverTime = Number(this.roleLevelData?.passiveCd);
        this.passiveRecoverDuration = Number.isFinite(recoverTime) ? Math.max(0, recoverTime) : 0;
        this.passiveRecoverRemainTime = 0;
        const cooldown = Number(this.roleLevelData?.initiativeCd);
        this.skill2Cooldown = Number.isFinite(cooldown) ? Math.max(0, cooldown) : 0;
    }

    useSkill2(): boolean {
        if (gm.isGamePause || this.hp <= 0 || this.armorRemainTime > 0 || this.isSkillCooling(2)) return false;
        const duration = Number(this.roleLevelData?.initiativeTime);
        if (!Number.isFinite(duration) || duration <= 0) return false;
        let values: unknown;
        try { values = JSON.parse(this.roleLevelData?.initiativeValue ?? '[]'); } catch { return false; }
        if (!Array.isArray(values) || values.length !== 2
            || !values.every(value => Number.isFinite(Number(value)))) return false;
        this.armorDamageReduction = Math.max(0, Number(values[0]));
        this.armorReflectRatio = Math.max(0, Number(values[1])) / 100;
        this.armorRemainTime = duration;
        this.armorDuration = duration;
        this.startSkillCooldown(2);
        this.emitSkillProgress(skill2RemainEvent, duration, true, duration);
        return true;
    }

    protected reduceIncomingDamage(damage: number): number {
        return Math.max(0, super.reduceIncomingDamage(damage)
            - (this.armorRemainTime > 0 ? this.armorDamageReduction : 0));
    }

    takeDamage(damage: number, source?: EnemyTarget, isReflected = false): boolean {
        if (!Number.isFinite(damage) || damage <= 0 || this.hp <= 0) return false;
        // 抵挡也视为受到攻击，重新开始连续无伤计时。
        this.passiveRecoverRemainTime = this.passiveMaxBlockCount > 0 ? this.passiveRecoverDuration : 0;
        if (this.passiveBlockCount > 0) {
            this.passiveBlockCount--;
            return false;
        }
        const reflectRatio = this.armorRemainTime > 0 && !isReflected ? this.armorReflectRatio : 0;
        const hpBefore = this.hp;
        const result = super.takeDamage(damage, source, isReflected);
        const hpDamage = Math.max(0, hpBefore - this.hp);
        // 护甲损失不计入反伤；反弹伤害仍可抵挡和减伤，但不能再次触发反弹。
        if (hpDamage > 0 && reflectRatio > 0 && source && source !== this
            && source.node?.isValid && source.node.activeInHierarchy && source.hp > 0) {
            source.takeDamage(hpDamage * reflectRatio, this, true);
        }
        return result;
    }

    protected update(dt: number): void {
        if (this.hp <= 0) { this.finishArmor(); return; }
        if (gm.isGamePause || dt <= 0) return;
        super.update(dt);
        if (this.passiveBlockCount < this.passiveMaxBlockCount) {
            this.passiveRecoverRemainTime = Math.max(0, this.passiveRecoverRemainTime - dt);
            if (this.passiveRecoverRemainTime <= 0) this.passiveBlockCount = this.passiveMaxBlockCount;
        } else {
            this.passiveRecoverRemainTime = 0;
        }
        if (this.armorRemainTime > 0) {
            this.armorRemainTime = Math.max(0, this.armorRemainTime - dt);
            if (this.armorRemainTime <= 0) this.finishArmor();
            else this.emitSkillProgress(skill2RemainEvent, this.armorRemainTime, true, this.armorDuration);
        }
    }

    protected onDisable(): void {
        super.onDisable();
        this.finishArmor();
    }

    playDeath(onComplete?: () => void) {
        this.finishArmor();
        super.playDeath(onComplete);
    }

    private finishArmor(): void {
        const wasActive = this.armorDuration > 0;
        this.armorRemainTime = 0;
        if (wasActive) this.emitSkillProgress(skill2RemainEvent, 0, false, this.armorDuration);
        this.armorDuration = 0;
    }
}
