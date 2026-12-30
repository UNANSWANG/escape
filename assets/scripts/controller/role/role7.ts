import { _decorator } from 'cc';
import { roleController, roleType } from './roleController';
const { ccclass } = _decorator;

@ccclass('role7')
export class role7 extends roleController {
    roleType: roleType = roleType.function;

    useSkill2(): boolean {
        return false;
    }
}
