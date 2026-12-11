import { _decorator } from 'cc';
import { roleController } from './roleController';
const { ccclass } = _decorator;

/** 角色表 roleId 为 4 的角色，主动技能暂未实现。 */
@ccclass('role4')
export class role4 extends roleController {
    /** 主动技能暂不可用，不触发占位冷却。 */
    useSkill2() {
        return false;
    }
}
