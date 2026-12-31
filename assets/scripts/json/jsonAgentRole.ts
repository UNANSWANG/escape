import { _decorator, Component, Node } from 'cc';
import { jsonBase } from './jsonBase';
const { ccclass, property } = _decorator;

export type MatchedAgentRole = Omit<JsonAgentRoleData, 'weaponId' | 'helmetId' | 'armorId'> & {
    weaponId: number;
    helmetId: number;
    armorId: number;
};

@ccclass('jsonAgentRole')
export class jsonAgentRole extends jsonBase {
    /** 表格名称 */
    tableName: string = "agentRole";
    protected jsonPath: string = "json/agentRole";
    protected tableUrl1: string = "https://cdn.taozigame.com/lt/config/15/agentRole.json";
    protected tableUrl2: string = "";

    /** 从指定类型的全部配置中等概率抽取，可重复抽取同一配置。 */
    randomRoles(types: number[], count: number): MatchedAgentRole[] {
        const candidates = (this.tableData ?? []).filter(row => types.includes(row.type));
        if (!candidates.length) return [];
        return Array.from({ length: count }, () => {
            const role = candidates[Math.floor(Math.random() * candidates.length)];
            return {
                ...role,
                weaponId: this.randomItemId(role.weaponId),
                helmetId: this.randomItemId(role.helmetId),
                armorId: this.randomItemId(role.armorId),
            };
        });
    }

    private randomItemId(value: string): number {
        try {
            const parsed = JSON.parse(value);
            const ids = (Array.isArray(parsed) ? parsed : [parsed]).filter(Number.isInteger);
            return ids.length ? ids[Math.floor(Math.random() * ids.length)] : -1;
        } catch {
            console.warn('agentRole 装备配置格式错误', value);
            return -1;
        }
    }

    get tableData(): JsonAgentRoleData[] {
        return this.data;
    }
}
export let agentRoleConfig = new jsonAgentRole();

export interface JsonAgentRoleData {
    /**编号 */
    id: number;
    /**类型 */
    type: number;
    /**角色id */
    roleId: number;
    /**皮肤id */
    skinId: number;
    /**武器 itemId（对应 weapons 表的 itemId） */
    weaponId: string;
    /**头盔 itemId（对应 equipment 表的 itemId） */
    helmetId: string;
    /**护甲 itemId（对应 equipment 表的 itemId） */
    armorId: string;
    /**检测范围 */
    detectRange: number;
    /**伤害倍率 */
    damageRatio: number;
    /**攻击间隔倍率 */
    attackIntervalRatio: number;
}


