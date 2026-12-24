import { _decorator, director, Rect, Vec2 } from 'cc';
import { EnemySpatialGrid } from './enemySpatialGrid';
import { soldiersController } from '../controller/enemy/soldiersController';
import type { bossBaseController } from '../controller/enemy/bossBaseController';
import type { skullController } from '../controller/enemy/skullController';
import type { roleController } from '../controller/role/roleController';

/** 玩家攻击、自动瞄准和技能共同使用的敌人类型。 */
export type EnemyTarget = soldiersController | bossBaseController | roleController;
const { ccclass, property } = _decorator;

@ccclass('enemyManager')
export class enemyManager {
    /**小兵数组 */
    readonly soldiersArr: soldiersController[] = [];
    /** 本局生成的 Boss。 */
    readonly bossesArr: bossBaseController[] = [];

    readonly aiRoles: roleController[] = [];
    readonly summonedSkulls: skullController[] = [];
    private readonly enemyGroups: ReadonlyArray<ReadonlyArray<EnemyTarget>> = [
        this.soldiersArr, this.bossesArr, this.aiRoles, this.summonedSkulls,
    ];

    private spatialGrid = new EnemySpatialGrid();
    private spatialFrame = -1;
    private spatialCounts: number[] = [];

    /** 共用当帧包围盒；名单变化后在下一次查询立即同步。 */
    queryEnemies(bounds: Rect, out: EnemyTarget[]) {
        const frame = director.getTotalFrames();
        if (this.spatialFrame !== frame
            || this.spatialCounts[0] !== this.soldiersArr.length
            || this.spatialCounts[1] !== this.bossesArr.length
            || this.spatialCounts[2] !== this.aiRoles.length
            || this.spatialCounts[3] !== this.summonedSkulls.length) {
            this.spatialCounts[0] = this.soldiersArr.length;
            this.spatialCounts[1] = this.bossesArr.length;
            this.spatialCounts[2] = this.aiRoles.length;
            this.spatialCounts[3] = this.summonedSkulls.length;
            this.spatialGrid.sync(this.enemyGroups);
            this.spatialFrame = frame;
        }
        return this.spatialGrid.query(bounds, out);
    }

    clearSpatialIndex() {
        this.spatialGrid.clear();
        this.spatialCounts.length = 0;
        this.spatialFrame = -1;
    }

    /** 统一受击目标。士兵与 Boss 保留各自的管理列表。 */
    get allEnemies(): EnemyTarget[] {
        return [...this.soldiersArr, ...this.bossesArr, ...this.aiRoles, ...this.summonedSkulls];
    }

    addSummonedSkull(skull: skullController): void {
        this.summonedSkulls.push(skull);
        this.spatialFrame = -1;
    }

    removeSummonedSkull(skull: skullController): void {
        const index = this.summonedSkulls.indexOf(skull);
        if (index < 0) return;
        this.summonedSkulls.splice(index, 1);
        this.spatialFrame = -1;
    }

    /**按士兵、Boss、AI 的顺序查找最近敌人，距离相同时选后遇到的目标。 */
    findNearestEnemy(x: number, y: number, rangeSquared: number): EnemyTarget {
        let nearestEnemy: EnemyTarget = null;
        let nearestDistanceSquared = rangeSquared;
        for (const group of this.enemyGroups) {
            for (const enemy of group) {
                const node = enemy?.node;
                if (!node?.isValid || !node.activeInHierarchy || enemy.hp <= 0) {
                    continue;
                }
                const position = node.position;
                const offsetX = position.x - x;
                const offsetY = position.y - y;
                const distanceSquared = offsetX * offsetX + offsetY * offsetY;
                if (distanceSquared <= nearestDistanceSquared) {
                    nearestEnemy = enemy;
                    nearestDistanceSquared = distanceSquared;
                }
            }
        }
        return nearestEnemy;
    }

    /**小兵id(单局累加) */
    soldierId: number = 0;

    /**当前关卡敌人全等级数据 */
    enemyAllData: any = [];

    /**敌人出生点位数组 */
    enemyBornPosArr: Vec2[] = [];

    /**根据id移除敌人 */
    removeEnemy(id: number) {
        let idx = -1;
        for (let i = 0; i < this.soldiersArr.length; i++) {
            let enemyComp = this.soldiersArr[i];
            if(enemyComp.id == id){
                idx = i;
                break;
            }
        }
        if(idx != -1){
            this.soldiersArr.splice(idx, 1);
            this.spatialFrame = -1;
        }
    }
}
export let enemyMgr = new enemyManager();

