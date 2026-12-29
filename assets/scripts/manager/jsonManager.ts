import { _decorator, Component, Node } from 'cc';
import { gm } from './gm';
import { GameEvent } from './configData';
import { commonConfig } from '../json/jsonCommon';
import { roleConfig } from '../json/jsonRole';
import { roleLevelConfig } from '../json/jsonRoleLevel';
import { itemConfig } from '../json/jsonItem';
import { equipmentConfig } from '../json/jsonEquipment';
import { weaponsConfig } from '../json/jsonWeapons';
import { roleSkinConfig } from '../json/jsonRoleSkin';
import { signConfig } from '../json/jsonSign';
import { containerConfig } from '../json/jsonContainer';
import { armsConfig } from '../json/jsonArms';
import { bossConfig } from '../json/jsonBoss';
import { mapConfig } from '../json/jsonMap';
import { rankConfig } from '../json/jsonRank';
import { agentRoleConfig } from '../json/jsonAgentRole';
import { nicknameConfig } from '../json/jsonNickname';
import { bossLevelConfig } from '../json/jsonBossLevel';
import { giftConfig } from '../json/jsonGift';
import { propsConfig } from '../json/jsonProps';
import { taskConfig } from '../json/jsonTask';
import { taskTypeConfig } from '../json/jsonTaskType';
import { taskTargetConfig } from '../json/jsonTaskTarget';
const { ccclass, property } = _decorator;

@ccclass('jsonManager')
export class jsonManager  {
    /**已加载的表格数量 */
    tableLoadNum = 0;
    private readonly tables = [
        commonConfig, roleConfig, roleLevelConfig, itemConfig, equipmentConfig, weaponsConfig,
        signConfig, roleSkinConfig, containerConfig, armsConfig, bossConfig, mapConfig,
        rankConfig, agentRoleConfig, nicknameConfig, bossLevelConfig, giftConfig,
        propsConfig, taskConfig, taskTypeConfig, taskTargetConfig,
    ];

    /**表格数量 */
    get tableNum() {
        return this.tables.length;
    }

    async preload(bundleReady: Promise<void>) {
        await Promise.all(this.tables.map(table => table.preloadTable(bundleReady)));
    }

    async load(){
        gm.Event.on(GameEvent.loadTable, this.loadCall, this);
        if(this.tableNum == 0){
            //没有表格直接加载完成
            gm.Event.emit(GameEvent.tableLoadComplete);
        }
        await Promise.all(this.tables.map(table => table.initTable()));
    }

    loadCall(name: string){
        this.tableLoadNum++;
        if(this.tableLoadNum == this.tableNum){
            gm.Event.emit(GameEvent.tableLoadComplete);
        }
    }
}

export let jsonMgr = new jsonManager();



