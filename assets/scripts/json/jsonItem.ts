import { _decorator, Component, Node } from 'cc';
import { jsonBase } from './jsonBase';
const { ccclass, property } = _decorator;

@ccclass('jsonItem')
export class jsonItem extends jsonBase {
    /** 表格名称 */
    tableName: string = "item";
    protected jsonPath: string = "json/item";
    protected tableUrl1: string = "https://cdn.taozigame.com/lt/config/15/item.json";
    protected tableUrl2: string = "";
    /** 按品质分组的物品数据；无品质的物品不会加入 */
    private itemDataByQuality: Map<number, JsonItemData[]> = new Map();

    protected processTableData(): void {
        super.processTableData();
        this.itemDataByQuality.clear();

        const rows = Array.isArray(this.data) ? this.data : Object.values(this.data ?? {});
        for (const itemData of rows as JsonItemData[]) {
            if (!Number.isFinite(itemData?.quality)) continue;

            const qualityItems = this.itemDataByQuality.get(itemData.quality) ?? [];
            qualityItems.push(itemData);
            this.itemDataByQuality.set(itemData.quality, qualityItems);
        }

        console.log(`--------->物品数据:`, this.itemDataByQuality);
    }

    /** 获取指定品质的全部物品数据 */
    getDataByQuality(quality: number): JsonItemData[] {
        if (!Number.isFinite(quality)) return [];
        return this.itemDataByQuality.get(quality) ?? [];
    }

    /** 根据 itemId 获取一条物品配置。 */
    getDataByItemId(itemId: number): JsonItemData | null {
        if (!Number.isFinite(itemId) || !this.data) return null;
        const rows = Array.isArray(this.data) ? this.data : Object.values(this.data);
        return rows.find((row: JsonItemData) => row?.itemId === itemId) ?? null;
    }

    /** 获取 item 表的全部配置。 */
    getAllData(): JsonItemData[] {
        if (!this.data) return [];
        const rows = Array.isArray(this.data) ? this.data : Object.values(this.data);
        return rows as JsonItemData[];
    }

    /**藏品图鉴排除表中前两条货币数据，再筛选有效品质。 */
    getCollectionBookData(): JsonItemData[] {
        return this.getAllData().slice(2)
            .filter((itemData) => Number.isFinite(itemData?.quality));
    }
}
export let itemConfig = new jsonItem();

export interface JsonItemData {
    /**编号*/
    id: number;
    /**类型 */
    type: number;
    /**物品id */
    itemId: number;
    /**名字 */
    name: string;
    /**品质 */
    quality: number;
    /**价值 */
    value: number;
    /**容量 */
    capacity: number;
    /**权重 */
    weight: number;
    /**黑市权重 */
    marketWeight: number;
}


