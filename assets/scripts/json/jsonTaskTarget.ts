import { _decorator } from 'cc';
import { jsonBase } from './jsonBase';
const { ccclass } = _decorator;


@ccclass('jsonTaskTarget')
export class jsonTaskTarget extends jsonBase {
    /** 表格名称 */
    tableName: string = "taskTarget";
    protected jsonPath: string = "json/taskTarget";
    protected tableUrl1: string = ""//"https://cdn.taozigame.com/lt/config/15/taskTarget.json";
    protected tableUrl2: string = "";

}
export let taskTargetConfig = new jsonTaskTarget();

export interface JsonTaskData {
    /**编号 */
    id: number;
    /**类型 */
    type: number;
    /**任务目标 */
    target: number;
    /**奖励 */
    reward: string;
}


