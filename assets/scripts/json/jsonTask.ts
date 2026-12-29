import { _decorator } from 'cc';
import { jsonBase } from './jsonBase';
const { ccclass } = _decorator;

@ccclass('jsonTask')
export class jsonTask extends jsonBase {
    /** 表格名称 */
    tableName: string = "task";
    protected jsonPath: string = "json/task";
    protected tableUrl1: string = ""//"https://cdn.taozigame.com/lt/config/15/task.json";
    protected tableUrl2: string = "";

    /**获取全部任务配置 */
    getAllData(): JsonTaskData[] {
        return this.data ?? [];
    }

    /**按任务类型分组，组内保留表格顺序 */
    getTaskGroupsByType(type: number): Map<number, JsonTaskData[]> {
        const groups = new Map<number, JsonTaskData[]>();
        for (const task of this.getAllData()) {
            if (task.type !== type) continue;

            const group = groups.get(task.taskType);
            if (group) {
                group.push(task);
            } else {
                groups.set(task.taskType, [task]);
            }
        }
        return groups;
    }
}
export let taskConfig = new jsonTask();

export interface JsonTaskData {
    /**编号 */
    id: number;
    /**类型 */
    type: number;
    /**任务类型 */
    taskType: number;
    /**数值，支持整数、参数数组或对应的 JSON 文本 */
    value?: number | (number | string | null)[] | string | null;
    /**奖励 */
    reward: string;
}


