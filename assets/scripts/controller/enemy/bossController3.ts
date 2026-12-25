import { _decorator, instantiate, Node, Quat, Sprite, Tween, UITransform, Vec3 } from 'cc';
import { bossLevelConfig } from '../../json/jsonBossLevel';
import { GameEvent } from '../../manager/configData';
import { audioMgr } from '../../manager/audioManager';
import { gm } from '../../manager/gm';
import { audioPath } from '../../manager/pathConfig';
import { pData } from '../../manager/playerData';
import { playerMgr } from '../../manager/playerManager';
import { uiMgr } from '../../manager/UIManager';
import { skillRangeRectLeftController } from '../indicator/skillRangeRectLeftController';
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

enum SkillStage { None, Start, Active, Wait, Charge, Release, Dash, Finish }

interface DashConfig {
    distance: number;
    width: number;
    waves: number;
    speed: number;
    chargeTime: number;
    impactRadius: number;
}

const summonRadius = 150;
const placementStep = 4;
const placementExtent = Math.floor(summonRadius / placementStep) * placementStep;
const placementOffsets: { x: number; y: number; distanceSquared: number }[] = [];

@ccclass('bossController3')
export class bossController3 extends bossBaseController {
    id = 3;
    protected skillCount = 2;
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
    private readonly summonCenter = new Vec3();
    private dashConfig: DashConfig = null;
    private dashWave = 0;
    private dashHit = false;
    private dashRangeNode: Node = null;
    private skillArea: UITransform = null;
    private dashCollider: UITransform = null;
    private skillAreaWidth = 0;
    private readonly skillAreaPosition = new Vec3();
    private readonly skillAreaRotation = new Quat();
    private readonly dashDirection = new Vec3();
    private readonly dashMove = new Vec3();
    private readonly dashStart = new Vec3();
    private readonly dashLocalStart = new Vec3();
    private readonly dashLocalEnd = new Vec3();
    private readonly dashCorners = [new Vec3(), new Vec3(), new Vec3(), new Vec3()];

    get isUsingSkill(): boolean { return this.skillStage !== SkillStage.None; }

    protected onLoad(): void {
        super.onLoad();
        this.skillArea = this.node.getChildByName('skillArea')?.getComponent(UITransform);
        this.dashCollider = this.node.getChildByName('colliderBox')?.getComponent(UITransform);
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

    protected startSkill(): boolean {
        if (super.startSkill()) return true;
        const fallbackIndex = (this.currentSkillIndex + 1) % this.skillCount;
        const started = fallbackIndex === 0 ? this.startSkill0() : this.startSkill1();
        if (started) this.currentSkillIndex = fallbackIndex;
        return started;
    }

    protected startSkill1(): boolean {
        if (this.isUsingSkill || !this.skillArea || !this.dashCollider || !this.gameComp
            || !uiMgr.skillRangeRectLeftPrefab || !this.roleAnim?.findAnimation(Boss3SkillAnimName.skill2_1)
            || !this.roleAnim.findAnimation(Boss3SkillAnimName.skill2_2)
            || !this.roleAnim.findAnimation(Boss3SkillAnimName.skill2_3)
            || !this.roleAnim.findAnimation(Boss3SkillAnimName.skill2_4)
            || !this.roleAnim.findAnimation(Boss3SkillAnimName.skill2_5)) return false;

        const data = bossLevelConfig.getDataByBossIdAndType(this.id, pData.selectMapData[1]);
        if (!data?.skill2Config) return false;
        let config: unknown;
        try {
            config = JSON.parse(data.skill2Config);
        } catch {
            return false;
        }
        if (!Array.isArray(config) || config.length !== 6 || !config.every(Number.isFinite)) return false;
        const [distance, width, waves, speed, chargeTime, impactRadius] = config;
        if (distance <= 0 || width <= 0 || !Number.isInteger(waves) || waves <= 0
            || speed <= 0 || chargeTime < 0 || impactRadius <= 0) return false;

        this.dashConfig = { distance, width, waves, speed, chargeTime, impactRadius };
        this.skillAreaWidth = this.skillArea.width;
        this.skillAreaPosition.set(this.skillArea.node.position);
        this.skillAreaRotation.set(this.skillArea.node.rotation);
        this.dashWave = 0;
        this.clearNavigationPath();
        this.skillVersion++;
        this.skillStage = SkillStage.Start;
        this.syncPause();
        this.playOnce(Boss3SkillAnimName.skill2_1, () => this.startDashCharge());
        return true;
    }

    protected updateSkill(dt: number): void {
        switch (this.skillStage) {
            case SkillStage.Wait:
                this.skillRemaining -= dt;
                if (this.skillRemaining <= 0) this.spawnWave();
                break;
            case SkillStage.Charge:
                this.skillRemaining -= dt;
                if (this.skillRemaining <= 0) this.releaseDash();
                break;
            case SkillStage.Dash:
                this.updateDash(dt);
                break;
        }
    }

    private startDashCharge(): void {
        const player = playerMgr.playerComp;
        if (!player?.node?.isValid || !player.node.activeInHierarchy || player.hp <= 0) {
            this.stopSkill();
            return;
        }
        const target = player.node.worldPosition;
        const origin = this.node.worldPosition;
        const dx = target.x - origin.x;
        const dy = target.y - origin.y;
        const distance = Math.hypot(dx, dy);
        this.faceTarget(target);
        if (distance > 1e-6) this.dashDirection.set(dx / distance, dy / distance, 0);
        else this.dashDirection.set(this.roleAnim.node.scale.x < 0 ? 1 : -1, 0, 0);
        const angle = Math.atan2(this.dashDirection.y, this.dashDirection.x) * 180 / Math.PI;
        this.skillArea.width = this.dashConfig.width;
        // 伤害矩形与预警共用冲刺中心线，避免预制体偏移使两者错开。
        this.skillArea.node.setPosition(0, 0, 0);
        this.skillArea.node.setWorldRotationFromEuler(0, 0, angle - 90);
        this.skillStage = SkillStage.Charge;
        this.skillRemaining = this.dashConfig.chargeTime;
        this.playAnimation(Boss3SkillAnimName.skill2_2, true, true);

        const range = instantiate(uiMgr.skillRangeRectLeftPrefab);
        this.dashRangeNode = range;
        this.node.addChild(range);
        range.setPosition(0, 0, 0);
        range.setWorldRotationFromEuler(0, 0, angle);
        const controller = range.getComponent(skillRangeRectLeftController) ?? range.addComponent(skillRangeRectLeftController);
        controller.init(this.dashConfig.distance, this.dashConfig.width, this.skillRemaining);
        this.syncPause();
        if (this.skillRemaining <= 0) this.releaseDash();
    }

    private releaseDash(): void {
        this.clearDashRange();
        this.skillStage = SkillStage.Release;
        this.playOnce(Boss3SkillAnimName.skill2_3, () => {
            this.skillStage = SkillStage.Dash;
            this.skillRemaining = this.dashConfig.distance;
            this.dashHit = false;
            this.playAnimation(Boss3SkillAnimName.skill2_4, true, true);
            audioMgr.playSceneLoop(this.node, audioPath.boss3Skill2);
        });
    }

    private updateDash(dt: number): void {
        const step = Math.min(this.skillRemaining, this.dashConfig.speed * dt);
        if (step <= 0) return;
        this.node.getWorldPosition(this.dashStart);
        this.placement.moveWorld(this.node, this.dashCollider, this.gameComp,
            this.dashDirection.x * step, this.dashDirection.y * step, this.dashMove, false);
        if (!this.dashHit) this.damageDuringDash();
        if (this.skillStage !== SkillStage.Dash) return;

        this.skillRemaining -= step;
        const forward = this.dashMove.x * this.dashDirection.x + this.dashMove.y * this.dashDirection.y;
        if (this.skillRemaining > 1e-6 && forward >= step - 1e-4) return;
        this.dashWave++;
        this.finishDashWave();
    }

    private damageDuringDash(): void {
        const player = playerMgr.playerComp;
        const area = this.skillArea;
        if (!player?.node?.isValid || !player.node.activeInHierarchy || player.hp <= 0
            || !player.hitArea?.isValid || !area?.isValid) return;
        const bounds = player.hitArea.getBoundingBoxToWorld();
        const corners = this.dashCorners;
        corners[0].set(bounds.xMin, bounds.yMin, 0);
        corners[1].set(bounds.xMax, bounds.yMin, 0);
        corners[2].set(bounds.xMax, bounds.yMax, 0);
        corners[3].set(bounds.xMin, bounds.yMax, 0);
        for (const point of corners) area.convertToNodeSpaceAR(point, point);
        area.convertToNodeSpaceAR(this.dashStart, this.dashLocalStart);
        area.convertToNodeSpaceAR(this.node.worldPosition, this.dashLocalEnd);
        const offsetX = this.dashLocalStart.x - this.dashLocalEnd.x;
        const offsetY = this.dashLocalStart.y - this.dashLocalEnd.y;
        const minX = -area.anchorX * area.width;
        const maxX = minX + area.width;
        const minY = -area.anchorY * area.height;
        const maxY = minY + area.height;
        for (let index = 0; index < 5; index++) {
            let axisX = index === 0 ? 1 : 0;
            let axisY = index === 1 ? 1 : 0;
            if (index === 2 || index === 3) {
                const corner = corners[index === 2 ? 1 : 3];
                axisX = -(corner.y - corners[0].y);
                axisY = corner.x - corners[0].x;
            } else if (index === 4) {
                axisX = -offsetY;
                axisY = offsetX;
            }
            let playerMin = Infinity;
            let playerMax = -Infinity;
            for (const point of corners) {
                const projection = point.x * axisX + point.y * axisY;
                playerMin = Math.min(playerMin, projection);
                playerMax = Math.max(playerMax, projection);
            }
            const shift = offsetX * axisX + offsetY * axisY;
            const areaMin = (axisX >= 0 ? minX : maxX) * axisX + (axisY >= 0 ? minY : maxY) * axisY;
            const areaMax = (axisX >= 0 ? maxX : minX) * axisX + (axisY >= 0 ? maxY : minY) * axisY;
            if (playerMax < areaMin + Math.min(0, shift) || areaMax + Math.max(0, shift) < playerMin) return;
        }
        this.dashHit = true;
        player.takeDamage(this.attackDamage * 1.5, this);
    }

    private finishDashWave(): void {
        audioMgr.stopSceneLoop(this.node);
        audioMgr.playSceneEffect(audioPath.boss3Attack);
        if (this.dashWave >= this.dashConfig.waves) {
            this.damageAtDashEnd();
            if (this.isUsingSkill) this.stopSkill();
            return;
        }
        this.skillStage = SkillStage.Finish;
        this.playOnce(Boss3SkillAnimName.skill2_5, () => this.startDashCharge(), () => this.damageAtDashEnd());
    }

    private damageAtDashEnd(): void {
        const player = playerMgr.playerComp;
        if (!player?.node?.isValid || !player.node.activeInHierarchy || player.hp <= 0
            || !player.hitArea?.isValid || !this.intersectsPlayerHitArea(this.dashConfig.impactRadius)) return;
        player.takeDamage(this.attackDamage * 1.8, this);
    }

    private clearDashRange(): void {
        if (this.dashRangeNode?.isValid) {
            this.dashRangeNode.active = false;
            this.dashRangeNode.destroy();
        }
        this.dashRangeNode = null;
    }

    private playOnce(name: Boss3SkillAnimName, complete: () => void, damage?: () => void): void {
        const version = this.skillVersion;
        const stage = this.skillStage;
        let completed = false;
        const isCurrent = () => !completed && this.isValid && this.hp > 0
            && this.skillVersion === version && this.skillStage === stage;
        const finish = () => {
            if (!isCurrent()) return;
            completed = true;
            complete();
        };
        const entry = this.playAnimation(name, false, true);
        if (!entry) {
            finish();
            return;
        }
        if (damage) {
            let damageTriggered = false;
            this.roleAnim.setTrackEventListener(entry, (_entry, event) => {
                if (gm.isGamePause || damageTriggered || !isCurrent()
                    || typeof event === 'number' || event.data.name !== 'damage') return;
                damageTriggered = true;
                damage();
            });
        }
        this.roleAnim.setTrackCompleteListener(entry, finish);
    }

    private spawnWave(): void {
        const config = this.summonConfig;
        const version = this.skillVersion;
        this.skillStage = SkillStage.Active;
        this.summonWave++;
        this.pendingShows = config.count;
        audioMgr.playSceneEffect(audioPath.boss3Skill1);
        this.node.getWorldPosition(this.summonCenter);
        for (let index = 0; index < config.count; index++) {
            const angle = index * 2 * Math.PI / config.count;
            const skull = instantiate(uiMgr.skullPrefab);
            this.node.parent.addChild(skull);
            if (!this.placeSkull(skull, this.summonCenter, angle)) {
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

        // 同一骷髅的候选落点共用一次空间查询，仍按距原落点由近到远检查。
        this.placement.cachePlacementColliders(this.gameComp,
            bounds.x - placementExtent, bounds.y - placementExtent,
            bounds.x + placementExtent + bounds.width, bounds.y + placementExtent + bounds.height);
        for (const offset of placementOffsets) {
            const x = originX + offset.x;
            const y = originY + offset.y;
            if (x < minX || x > maximum.x || y < minY || y > maximum.y) continue;
            if (!this.placement.isPlacementBlockedInCachedArea(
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
        this.clearDashRange();
        if (this.dashConfig && this.skillArea?.isValid) {
            this.skillArea.width = this.skillAreaWidth;
            this.skillArea.node.setPosition(this.skillAreaPosition);
            this.skillArea.node.setRotation(this.skillAreaRotation);
        }
        this.dashConfig = null;
        if (this.hp > 0) this.playAnimation(BossAnimName.idle);
    }

    private syncPause(): void {
        if (this.roleAnim) this.roleAnim.paused = gm.isGamePause;
        const sprite = this.dashRangeNode?.getChildByName('bg')?.getComponent(Sprite);
        if (!sprite) return;
        if (gm.isGamePause) Tween.pauseAllByTarget(sprite);
        else Tween.resumeAllByTarget(sprite);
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
