import { _decorator, Component, Node } from 'cc';
import { ccTools } from '../extention/generalTools';
import { jsonBase } from './jsonBase';
const { ccclass, property } = _decorator;

/** 容器表中 type 字段的取值 */
export enum ContainerType {
    /** 物资盒 */
    SupplyBox = 0,
    /** 淘汰盒 */
    EliminationBox = 1,
    /** Boss 盒 */
    BossBox = 2,
    /** 保险箱 */
    SafeBox = 3,
    /** 航空箱 */
    AirBox = 4,
    /** 工具柜 */
    ToolBox = 5,
    /** 鸟窝 */
    NestBox = 6,
}

@ccclass('jsonContainer')
export class jsonContainer extends jsonBase {
    /** 表格名称 */
    tableName: string = "container";
    protected jsonPath: string = "json/container";
    protected tableUrl1: string = "https://cdn.taozigame.com/lt/config/15/container.json";
    protected tableUrl2: string = "";

    protected processTableData(): void {
        super.processTableData();
    }

    /** 根据容器类型和当前关卡奖励等级获取配置；奖励等级来自地图表。 */
    getDataByType(type: ContainerType, rewardLevel: number): JsonContainerData | null {
        if (!this.data) return null;
        const rows = Array.isArray(this.data) ? this.data : Object.values(this.data);
        return rows.find((row: JsonContainerData) => row?.type === type && row.rewardLevel === rewardLevel) ?? null;
    }

    getRandomContainerByRewardLevel(rewardLevel: number): JsonContainerData | null {
        const rows: JsonContainerData[] = Object.values(this.data ?? {});
        const candidates = rows.filter(row => row?.rewardLevel === rewardLevel);
        const weights = candidates.map(row => Number.isFinite(row.containerWeight) ? row.containerWeight : 0);
        const index = ccTools.getWeightedRandomIndex(weights);
        return candidates[index] ?? rows[0] ?? null;
    }
}
export let containerConfig = new jsonContainer();

export interface JsonContainerData {
    /**编号*/
    id: number;
    /**类型 */
    type: number;
    /**奖励等级 */
    rewardLevel: number;
    /**名字 */
    name: string;
    /**字体颜色 */
    fontColor: string;
    /**物品概率权重 */
    probabilityWeight: string;
    /**物品数量权重 */
    itemNumWeight: string;
    /**容器权重 */
    containerWeight: number;
}

