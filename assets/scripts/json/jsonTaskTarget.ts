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

    /**根据类型获取任务目标配置 */
    getDataByType(type: number): JsonTaskTargetData[] {
        return (this.data as JsonTaskTargetData[] | undefined)?.filter(row => row.type === type) ?? [];
    }
}
export let taskTargetConfig = new jsonTaskTarget();

export interface JsonTaskTargetData {
    /**编号 */
    id: number;
    /**类型 */
    type: number;
    /**任务目标 */
    target: number;
    /**奖励 */
    reward: string;
}


