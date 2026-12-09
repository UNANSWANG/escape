import { _decorator } from 'cc';
import { roleAnimName, roleController, roleType } from './roleController';
import { uiMgr } from '../../manager/UIManager';
const { ccclass } = _decorator;

@ccclass('role3')
export class role3 extends roleController {
    roleType: roleType = roleType.advance;

    /** 翻滚与角色 0 的滑铲使用相同的动画和移速倍率。 */
    skill1TimeScale = 4;
    skill1SpeedScale = 4;
    skill1Cooldown = 15;
    private isRolling = false;

    initData(): void {
        this.skill1Cooldown = this.roleLevelData?.passiveCd ?? 15;
        this.skill2Cooldown = this.roleLevelData?.initiativeCd ?? 50;
    }

    get isMoveDirectionLocked() { return this.isRolling; }

    get moveSpeed() {
        return this.baseMoveSpeed * (this.isRolling ? this.skill1SpeedScale : 1);
    }

    /** 翻滚期间锁定移动方向，仅播放 skill1 动画。 */
    useSkill1() {
        if (this.isRolling || this.isSkillCooling(1) || !this.roleAnim?.skeletonData) return false;
        if (!this.isAI && !this.gameComp?.hasMoveDirectionInput()) {
            uiMgr.showTips('需要先移动');
            return false;
        }
        const entry = this.roleAnim.setAnimation(0, roleAnimName.useSkill1, false);
        if (!entry) return false;

        this.isRolling = true;
        entry.timeScale = Math.max(0.01, this.skill1TimeScale);
        this.curRoleAnimName = roleAnimName.useSkill1;
        this.roleAnim.setTrackCompleteListener(entry, () => this.finishRoll());
        this.startSkillCooldown(1);
        return true;
    }

    /** 主动技能暂未实现，不触发效果或冷却。 */
    useSkill2() {
        return false;
    }

    protected onDisable(): void {
        super.onDisable();
        this.finishRoll();
    }

    playDeath(onComplete?: () => void) {
        this.finishRoll();
        super.playDeath(onComplete);
    }

    private finishRoll(): void {
        if (!this.isRolling) return;
        this.isRolling = false;
        this.curRoleAnimName = '';
    }
}
