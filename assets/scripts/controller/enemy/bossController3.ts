import { _decorator, instantiate, Node, UITransform, Vec3 } from 'cc';
import { bossLevelConfig } from '../../json/jsonBossLevel';
import { GameEvent } from '../../manager/configData';
import { gm } from '../../manager/gm';
import { pData } from '../../manager/playerData';
import { uiMgr } from '../../manager/UIManager';
import { StaticCollisionMover } from '../staticCollisionMover';
import { BossAnimName, bossBaseController } from './bossBaseController';
import { skullController, type SkullStats } from './skullController';
const { ccclass } = _decorator;

/** Boss3 专属技能动画。 */
enum Boss3SkillAnimName {
    skill1_1 = 'skill1_1',
    skill1_2 = 'skill1_2',
    skill1_3 = 'skill1_3',
    skill2_1 = 'skill2_1',
    skill2_2 = 'skill2_2',
    skill2_3 = 'skill2_3',
    skill2_4 = 'skill2_4',
    skill2_5 = 'skill2_5',
}

interface SummonConfig extends SkullStats {
    count: number;
    waves: number;
    interval: number;
}

enum SkillStage { None, Start, Active, Wait, Finish }

const summonRadius = 150;
const placementStep = 4;
const placementExtent = Math.floor(summonRadius / placementStep) * placementStep;
const placementOffsets: { x: number; y: number; distanceSquared: number }[] = [];

@ccclass('bossController3')
export class bossController3 extends bossBaseController {
    id = 3;
    protected skillCount = 1;
    protected fallbackCombatConfigId = 2;
    private summonConfig: SummonConfig = null;
    private summonWave = 0;
    private pendingShows = 0;
    private skillRemaining = 0;
    private skillStage = SkillStage.None;
    private skillVersion = 0;
    private readonly placement = new StaticCollisionMover();
    private readonly spawnPoint = new Vec3();
    private readonly clampedPoint = new Vec3();

    get isUsingSkill(): boolean { return this.skillStage !== SkillStage.None; }

    protected onLoad(): void {
        super.onLoad();
        gm.Event?.on(GameEvent.gamePause, this.syncPause, this);
        gm.Event?.on(GameEvent.gameResume, this.syncPause, this);
    }

    protected startSkill0(): boolean {
        if (this.isUsingSkill || !uiMgr.skullPrefab || !this.node.parent
            || !this.roleAnim?.findAnimation(Boss3SkillAnimName.skill1_1)
            || !this.roleAnim.findAnimation(Boss3SkillAnimName.skill1_2)
            || !this.roleAnim.findAnimation(Boss3SkillAnimName.skill1_3)) return false;

        const data = bossLevelConfig.getDataByBossIdAndType(this.id, pData.selectMapData[1]);
        if (!data?.skill1Config) return false;
        let config: unknown;
        try {
            config = JSON.parse(data.skill1Config);
        } catch {
            return false;
        }
        if (!Array.isArray(config) || config.length !== 9 || !config.every(Number.isFinite)) return false;
        const [count, waves, interval, attack, hp, speed, attackDistance, attackInterval, lifetime] = config;
        if (!Number.isInteger(count) || count <= 0 || !Number.isInteger(waves) || waves <= 0
            || interval < 0 || attack < 0 || hp <= 0 || speed < 0
            || attackDistance <= 0 || attackInterval < 0 || lifetime <= 0) return false;
        this.summonConfig = { count, waves, interval, attack, hp, speed, attackDistance, attackInterval, lifetime };
        this.summonWave = 0;
        this.clearNavigationPath();
        this.skillVersion++;
        this.skillStage = SkillStage.Start;
        this.syncPause();
        this.playOnce(Boss3SkillAnimName.skill1_1, () => {
            this.playAnimation(Boss3SkillAnimName.skill1_2, true, true);
            this.spawnWave();
        });
        return true;
    }

    protected chaseDuringSkill(_target: Vec3, _dt: number): void {}

    protected updateSkill(dt: number): void {
        if (this.skillStage !== SkillStage.Wait) return;
        this.skillRemaining -= dt;
        if (this.skillRemaining <= 0) this.spawnWave();
    }

    private playOnce(name: Boss3SkillAnimName, complete: () => void): void {
        const version = this.skillVersion;
        const stage = this.skillStage;
        const finish = () => {
            if (!this.isValid || this.hp <= 0 || this.skillVersion !== version || this.skillStage !== stage) return;
            complete();
        };
        const entry = this.playAnimation(name, false, true);
        if (entry) this.roleAnim.setTrackCompleteListener(entry, finish);
        else finish();
    }

    private spawnWave(): void {
        const config = this.summonConfig;
        const version = this.skillVersion;
        this.skillStage = SkillStage.Active;
        this.summonWave++;
        this.pendingShows = config.count;
        const center = this.node.worldPosition.clone();
        for (let index = 0; index < config.count; index++) {
            const angle = index * 2 * Math.PI / config.count;
            const skull = instantiate(uiMgr.skullPrefab);
            this.node.parent.addChild(skull);
            if (!this.placeSkull(skull, center, angle)) {
                skull.destroy();
                this.finishShow(version);
                continue;
            }
            skull.addComponent(skullController).initSummon(this.gameComp, config, () => this.finishShow(version));
        }
    }

    private finishShow(version: number): void {
        if (!this.isValid || this.hp <= 0 || this.skillVersion !== version || this.skillStage !== SkillStage.Active) return;
        this.pendingShows--;
        if (this.pendingShows > 0) return;
        if (this.summonWave < this.summonConfig.waves) {
            this.skillStage = SkillStage.Wait;
            this.skillRemaining = this.summonConfig.interval;
            return;
        }
        this.skillStage = SkillStage.Finish;
        this.playOnce(Boss3SkillAnimName.skill1_3, () => this.stopSkill());
    }

    private placeSkull(skull: Node, center: Vec3, angle: number): boolean {
        const collider = skull.getChildByName('colliderBox')?.getComponent(UITransform);
        if (!collider) return false;
        this.spawnPoint.set(center.x + summonRadius * Math.cos(angle),
            center.y + summonRadius * Math.sin(angle), center.z);
        this.gameComp.clampWorldPointToMap(skull, this.spawnPoint, this.clampedPoint);
        skull.setWorldPosition(this.clampedPoint);
        const bounds = collider.getBoundingBoxToWorld();
        const originX = this.clampedPoint.x;
        const originY = this.clampedPoint.y;
        if (!this.placement.isPlacementBlocked(this.gameComp, bounds.x, bounds.y, bounds.width, bounds.height)) return true;

        if (!placementOffsets.length) {
            for (let x = -placementExtent; x <= placementExtent; x += placementStep) {
                for (let y = -placementExtent; y <= placementExtent; y += placementStep) {
                    const distanceSquared = x * x + y * y;
                    if (distanceSquared > 0 && distanceSquared <= summonRadius * summonRadius) {
                        placementOffsets.push({ x, y, distanceSquared });
                    }
                }
            }
            placementOffsets.sort((first, second) => first.distanceSquared - second.distanceSquared);
        }
        this.spawnPoint.set(originX - placementExtent, originY - placementExtent, center.z);
        const minimum = this.gameComp.clampWorldPointToMap(skull, this.spawnPoint, this.clampedPoint);
        const minX = minimum.x;
        const minY = minimum.y;
        this.spawnPoint.set(originX + placementExtent, originY + placementExtent, center.z);
        const maximum = this.gameComp.clampWorldPointToMap(skull, this.spawnPoint, this.clampedPoint);
        for (const offset of placementOffsets) {
            const x = originX + offset.x;
            const y = originY + offset.y;
            if (x < minX || x > maximum.x || y < minY || y > maximum.y) continue;
            if (!this.placement.isPlacementBlocked(this.gameComp,
                bounds.x + offset.x, bounds.y + offset.y, bounds.width, bounds.height)) {
                skull.setWorldPosition(x, y, center.z);
                return true;
            }
        }
        skull.setWorldPosition(center);
        this.gameComp.keepNodeInsideMap(skull);
        const fallbackBounds = collider.getBoundingBoxToWorld();
        return !this.placement.isPlacementBlocked(this.gameComp,
            fallbackBounds.x, fallbackBounds.y, fallbackBounds.width, fallbackBounds.height);
    }

    protected stopSkill(): void {
        super.stopSkill();
        if (!this.isUsingSkill) return;
        this.skillVersion++;
        this.skillStage = SkillStage.None;
        this.summonConfig = null;
        this.summonWave = 0;
        this.pendingShows = 0;
        this.skillRemaining = 0;
        if (this.hp > 0) this.playAnimation(BossAnimName.idle);
    }

    private syncPause(): void {
        if (this.roleAnim) this.roleAnim.paused = gm.isGamePause;
    }

    protected onDisable(): void {
        this.stopSkill();
        super.onDisable();
    }

    protected onDestroy(): void {
        gm.Event?.off(GameEvent.gamePause, this.syncPause, this);
        gm.Event?.off(GameEvent.gameResume, this.syncPause, this);
        super.onDestroy();
    }
}
