import { _decorator } from 'cc';
import { jsonBase } from './jsonBase';
const { ccclass } = _decorator;

/**礼包配置表中的类型 */
export enum GiftType {
    Limited = 0,
    Starter = 1,
}

@ccclass('jsonGift')
export class jsonGift extends jsonBase {
    /** 表格名称 */
    tableName: string = "gift";
    protected jsonPath: string = "json/gift";
    protected tableUrl1: string = "https://cdn.taozigame.com/lt/config/15/gift.json";
    protected tableUrl2: string = "";

    /**根据礼包 id 获取礼包配置 */
    getGiftData(giftId: number): JsonGiftData | null {
        return this.tableData?.find(row => row.giftId === giftId) ?? null;
    }

    get tableData(): JsonGiftData[] {
        return this.data;
    }
}
export let giftConfig = new jsonGift();

export interface JsonGiftData {
    /**编号 */
    id: number;
    /**礼包名 */
    name: string;
    /**礼包id */
    giftId: number;
    /**类型 */
    type: number;
    /**新手礼包填角色 ID，限时礼包填 [[物品 ID, 数量], ...] */
    reward?: number | string | number[][];
    /**限时礼包的随机物品池，格式为 [[物品 ID, 数量], ...] */
    randomReward?: string | number[][];
    /**随机奖励数(不重复) */
    randomRewardCount?: number;
    /**时间(小时) */
    time: number;
    /**描述1 */
    desc1: string;
    /**描述2 */
    desc2: string;
}


