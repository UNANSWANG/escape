import { _decorator, Component, Node } from 'cc';
import { roleController } from '../controller/role/roleController';
import { agentRoleConfig, JsonAgentRoleData } from '../json/jsonAgentRole';
import { nicknameConfig } from '../json/jsonNickname';
import { mapConfig } from '../json/jsonMap';
import { ccTools } from '../extention/generalTools';
const { ccclass, property } = _decorator;

@ccclass('playerManager')
export class playerManager {
    /** 匹配时确定的本局 AI 配置和昵称，进入游戏时直接复用。 */
    matchedAIRoles: (JsonAgentRoleData & { nickname: string })[] = [];

    /**普通匹配和首次引导共用阵容生成，人数包含玩家。 */
    prepareMatch(mapIdx: number, difficultyType: number, count: number): number {
        //去掉空昵称、重复昵称和玩家专用的昵称
        const nicknameData = nicknameConfig.roleNicknameAllData || [];
        const nicknameSet = new Set<string>();
        nicknameData.forEach(data => {
            const nickname = data.nickname?.trim();
            if (nickname && nickname !== '你') {
                nicknameSet.add(nickname);
            }
        });
        const nicknamePool = Array.from(nicknameSet);
        ccTools.shuffleArray(nicknamePool);

        const playerCount = Number.isFinite(count) ? Math.max(1, Math.floor(count)) : 6;
        const aiCount = playerCount - 1;
        this.matchedAIRoles = [];
        const mapData = mapConfig.getMapData(mapIdx, difficultyType);
        const agentList: unknown = mapData?.agentList;
        let agentTypes: number[] = [];
        try {
            //agentList 可能是数组，也可能是表格里的 JSON 字符串
            let types = agentList;
            if (typeof agentList === 'string') {
                types = JSON.parse(agentList);
            }
            if (Array.isArray(types)) {
                agentTypes = types.filter(value => Number.isInteger(value));
            }
        } catch {
            console.warn('地图 agentList 配置格式错误', agentList);
        }

        const matchedRoles = agentRoleConfig.randomRoles(agentTypes, aiCount);
        this.matchedAIRoles = matchedRoles.map((data, index) => ({
            ...data,
            nickname: nicknamePool.pop() || `玩家${index + 1}`,
        }));
        if (this.matchedAIRoles.length !== aiCount) {
            throw new Error('agentRole 表中没有符合地图 agentList 的 AI 配置');
        }
        return playerCount;
    }

    /**玩家节点 */
    player: Node = null;
    /**当前角色实际挂载的控制脚本 */
    private roleComp: roleController = null;
    /**相机跟随玩家 */
    cameraFollow: boolean = false;

    /**玩家组件 */
    get playerComp(): roleController {
        if(!this.player){
            return null;
        }
        return this.roleComp || this.player.getComponent(roleController);
    }

    /**记录根据角色 id 创建出的专属角色脚本。 */
    setPlayerComp(roleComp: roleController) {
        this.roleComp = roleComp;
    }

    /**清理玩家引用。 */
    clearPlayer() {
        this.player = null;
        this.roleComp = null;
    }
}
export let playerMgr = new playerManager();

