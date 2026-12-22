import { _decorator, Component, Node } from 'cc';
import { jsonBase } from './jsonBase';
const { ccclass, property } = _decorator;

@ccclass('jsonGift')
export class jsonGift extends jsonBase {
    /** 表格名称 */
    tableName: string = "gift";
    protected jsonPath: string = "json/gift";
    protected tableUrl1: string = "https://cdn.taozigame.com/lt/config/15/gift.json";
    protected tableUrl2: string = "";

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
    /**奖励 */
    reward: string;
    /**随机奖励 */
    randomReward: string;
    /**随机奖励数(不重复) */
    randomRewardCount: number;
    /**时间(小时) */
    time: number;
}


