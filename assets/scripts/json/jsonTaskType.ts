import { _decorator } from 'cc';
import { jsonBase } from './jsonBase';
const { ccclass } = _decorator;

@ccclass('jsonTaskType')
export class jsonTaskType extends jsonBase {
    /** 表格名称 */
    tableName: string = "taskType";
    protected jsonPath: string = "json/taskType";
    protected tableUrl1: string = ""//"https://cdn.taozigame.com/lt/config/15/taskType.json";
    protected tableUrl2: string = "";

    /**根据类型获取任务类型配置 */
    getDataByType(type: number): JsonTaskTypeData | null {
        return this.data?.find((row: JsonTaskTypeData) => row.type === type) ?? null;
    }
}
export let taskTypeConfig = new jsonTaskType();

export interface JsonTaskTypeData {
    /**编号 */
    id: number;
    /**类型 */
    type: number;
    /**描述 */
    desc: string;
}



