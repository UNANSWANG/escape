import { _decorator } from 'cc';
import { jsonBase } from './jsonBase';
const { ccclass } = _decorator;

@ccclass('jsonProps')
export class jsonProps extends jsonBase {
    /** 表格名称 */
    tableName: string = "props";
    protected jsonPath: string = "json/props";
    protected tableUrl1: string = ""//"https://cdn.taozigame.com/lt/config/15/props.json";
    protected tableUrl2: string = "";

    /** 根据 itemId 获取一条道具配置。 */
    getDataByItemId(itemId: number): JsonPropsData | null {
        if (!Number.isFinite(itemId) || !this.data) return null;
        const rows = Array.isArray(this.data) ? this.data : Object.values(this.data);
        return rows.find((row: JsonPropsData) => row?.itemId === itemId) ?? null;
    }

    /** 获取 props 表的全部配置。 */
    getAllData(): JsonPropsData[] {
        if (!this.data) return [];
        const rows = Array.isArray(this.data) ? this.data : Object.values(this.data);
        return rows as JsonPropsData[];
    }

}
export let propsConfig = new jsonProps();

export interface JsonPropsData {
    /**编号 */
    id: number;
    /**物品id */
    itemId: number;
    /**类型 */
    type: number;
    /**名称 */
    name: string;
    /**品质 */
    quality: number;
}


