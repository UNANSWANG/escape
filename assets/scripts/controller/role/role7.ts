import { _decorator } from 'cc';
import { roleController, roleType } from './roleController';
import { gm } from '../../manager/gm';
const { ccclass } = _decorator;

@ccclass('role7')
export class role7 extends roleController {
    roleType: roleType = roleType.function;
    private passiveCooldownReduction = 0;

    initData(): void {
        super.initData();
        const passiveValue = Number(this.roleLevelData?.passiveValue);
        const cooldown = Number(this.roleLevelData?.initiativeCd);
        this.passiveCooldownReduction = Number.isFinite(passiveValue) ? Math.max(0, passiveValue) : 0;
        this.skill2Cooldown = Number.isFinite(cooldown) ? Math.max(0, cooldown) : 0;
    }

    onEnemyDefeated(): void {
        if (this.hp > 0) this.reduceActiveSkillCooldown(this.passiveCooldownReduction);
    }

    useSkill2(): boolean {
        if (gm.isGamePause || this.hp <= 0 || this.isSkillCooling(2)
            || !this.gameComp?.callAirdrop(this.node.worldPosition)) return false;
        this.startSkillCooldown(2);
        return true;
    }
}
