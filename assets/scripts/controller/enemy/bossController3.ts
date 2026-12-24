import { _decorator } from 'cc';
import { bossBaseController } from './bossBaseController';
const { ccclass } = _decorator;

/** Boss3 专属技能动画，当前仅记录 Spine 动画名。 */
enum Boss3SkillAnimName {
    skill1_1 = 'skill1_1',
    skill1_2 = 'skill1_2',
    skill1_3 = 'skill1_3',
    skill2_1 = 'skill2_1',
    skill2_2 = 'skill2_2',
    skill2_3 = 'skill2_3',
}

/** 普攻使用基类的 attack 动画，在 damage 事件帧结算。 */
@ccclass('bossController3')
export class bossController3 extends bossBaseController {
    id = 3;
    protected skillCount = 0;
    protected fallbackCombatConfigId = 2;
}
