import { audioMgr } from '../../manager/audioManager';
import { _decorator, instantiate, Node, Quat, Rect, sp, Sprite, SpriteFrame, Tween, UITransform, Vec3 } from 'cc';
import { BossAnimName, bossBaseController } from './bossBaseController';
import { commonConfig } from '../../json/jsonCommon';
import { bossConfig } from '../../json/jsonBoss';
import { ccTools } from '../../extention/generalTools';
import { GameEvent } from '../../manager/configData';
import { gm } from '../../manager/gm';
import { playerMgr } from '../../manager/playerManager';
import { audioPath, imgPath, spinePath } from '../../manager/pathConfig';
import { uiMgr } from '../../manager/UIManager';
import { skillRangeRectController } from '../indicator/skillRangeRectController';
import { bossLevelConfig } from '../../json/jsonBossLevel';
import { pData } from '../../manager/playerData';
import { ccResTools } from '../../extention/resTools';
const { ccclass } = _decorator;

/** 本 Boss 专属技能动画。 */
enum Boss1SkillAnimName {
    /** 技能起手：原地播放一次，完成后进入蓄力并显示范围。 */
    skill1 = 'skill1',
    /** 蓄力：原地循环播放，范围预警在 Boss 表 chargeTime 秒内填满。 */
    skill2 = 'skill2',
    /** 释放前动作：范围预警完成后播放一次，完成后开始剑雨。 */
    skill3 = 'skill3',
    /** 释放剑雨：原地循环 Boss 表 duration 秒，期间造成范围伤害并获得减伤。 */
    skill4 = 'skill4',
    /** 技能收招：原地播放一次，完成后恢复追击、普攻和怒气积攒。 */
    skill5 = 'skill5',
}

enum SkillStage { None, Start, Prepare, Release, Active, Finish }

interface SwordAttack {
    node: Node;
    transform: UITransform;
    halfWidth: number;
    halfHeight: number;
    angle: number;
    direction: Vec3;
    flying: boolean;
    remainingDistance: number;
}

/** Boss1：剑雨与分波旋转剑弹幕。 */
@ccclass('bossController1')
export class bossController1 extends bossBaseController {
    id = 1;
    protected skillCount = 2;
    private swordsActive = false;
    /** 单次攻击数量、波数、飞行距离、首次蓄力下限、首次蓄力上限、发射间隔、飞行速度。 */
    private swordConfig: number[] = null;
    /** 第二技能已经发射的波数。 */
    private swordWave = 0;
    /** 第二技能是否正在等待下一波剑生成；生成后改为等待发射间隔。 */
    private swordWaitingToSpawn = false;
    /** 第二技能剑弹幕的父节点，独立于 Boss 的朝向和缩放。 */
    private swordRoot: Node = null;
    /** 第二技能所有剑弹幕共用的图片资源。 */
    private swordFrame: SpriteFrame = null;
    /** 第二技能尚未销毁的剑，包括环绕蓄力和各波正在飞行的剑。 */
    private swords: SwordAttack[] = [];
    private readonly idleSwords: SwordAttack[] = [];
    private readonly swordStart = new Vec3();
    private readonly swordEnd = new Vec3();
    private readonly swordHitBounds = new Rect();
    /** 第一技能剑雨的矩形作用区域，用于范围预警和玩家受击检测。 */
    private skillArea: UITransform = null;
    /** 第一技能蓄力时长，单位为秒，读取 Boss 表 chargeTime。 */
    private skillPrepare = 0;
    /** 第一技能剑雨持续时长，单位为秒，读取 Boss 表 duration。 */
    private skillDuration = 0;
    /** 第一技能剑雨期间的减伤比例，取值为 0～1。 */
    private skillReduce = 0;
    /** 当前技能阶段，两个技能共用；None 表示未释放技能。 */
    private skillStage = SkillStage.None;
    /** 当前蓄力或持续阶段的剩余时间，单位为秒，两个技能共用。 */
    private skillRemaining = 0;
    /** 第一技能距离下一次剑雨伤害结算的剩余时间，单位为秒。 */
    private tickRemaining = 0;
    /** 技能版本号，用于使中断或重新释放前的动画回调、异步加载结果失效。 */
    private skillVersion = 0;
    /** 第一技能的矩形范围预警节点。 */
    private rangeNode: Node = null;
    /** 第一技能的剑雨特效节点。 */
    private rainNode: Node = null;
    /** 第一技能剑雨特效的 Spine 组件，用于播放、暂停和清理动画。 */
    private rainSkeleton: sp.Skeleton = null;
    /** 暂停前 Boss 动画的播放速度；null 表示尚未缓存，恢复时还原。 */
    private pausedRoleSpeed: number = null;

    /** 第二技能：剑环绕 Boss 的半径，单位为世界坐标距离。 */
    private swordRadius = 200;
    /** 第二技能：剑环绕中心相对 Boss 的 Y 轴偏移，正值向上，单位为世界坐标距离。 */
    private swordCenterOffsetY = 100;
    /** 第二技能：蓄力期间剑顺时针旋转的速度，单位为度/秒。 */
    private swordRotateSpeed = 100;
    /** 第二技能：读取 skill2Config[6] 的飞行速度，单位为世界坐标距离/秒；同时用于计算每波飞行时长。 */
    private swordSpeed = 0;

    get isUsingSkill(): boolean { return this.skillStage !== SkillStage.None; }

    protected onLoad(): void {
        super.onLoad();
        this.skillArea = this.node.getChildByName('skillArea')?.getComponent(UITransform);
        gm.Event?.on(GameEvent.gamePause, this.pauseSkillEffects, this);
        gm.Event?.on(GameEvent.gameResume, this.resumeSkillEffects, this);
    }

    protected initData(): void {
        super.initData();
        const data = bossConfig.getDataById(this.id);
        const prepare = data?.chargeTime;
        const duration = data?.duration;
        const reduce = commonConfig.getValueNumber('boss1SkillReduce');
        this.skillPrepare = Number.isFinite(prepare) ? Math.max(0, prepare) : 0;
        this.skillDuration = Number.isFinite(duration) ? Math.max(0, duration) : 0;
        this.skillReduce = Number.isFinite(reduce) ? Math.max(0, Math.min(1, reduce / 100)) : 0;
    }

    protected startSkill0(): boolean {
        if (this.isUsingSkill || this.skillDuration <= 0 || !this.skillArea
            || !this.bottomEffect || !uiMgr.skillRangeRectPrefab || !uiMgr.gameSpineItemPrefab) return false;
        this.clearNavigationPath();
        this.skillVersion++;
        this.skillStage = SkillStage.Start;
        this.playSkillOnce(Boss1SkillAnimName.skill1, () => {
            this.skillStage = SkillStage.Prepare;
            this.skillRemaining = this.skillPrepare;
            this.playAnimation(Boss1SkillAnimName.skill2, true, true);
            this.showRange();
            if (this.skillRemaining <= 0) this.startRelease();
        });
        return true;
    }

    protected startSkill1(): boolean {
        if (this.isUsingSkill || !this.node.parent) return false;
        const config = JSON.parse(bossLevelConfig.getDataByBossIdAndType(this.id, pData.selectMapData[1])?.skill2Config);
        if (!Array.isArray(config) || config.length !== 7 || !config.every(value => Number.isFinite(value))
            || config[0] < 1 || config[1] < 1 || config[2] <= 0 || config[3] < 0 || config[4] < config[3]
            || config[5] < 0 || config[6] <= 0) return false;
        this.swordConfig = [...config];
        this.swordSpeed = config[6];
        this.clearNavigationPath();
        this.skillVersion++;
        this.swordsActive = true;
        this.swordWave = 0;
        this.swordWaitingToSpawn = false;
        this.skillStage = SkillStage.Start;
        void this.loadSwords(this.skillVersion);
        return true;
    }

    private async loadSwords(version: number): Promise<void> {
        try {
            const frame = await ccResTools.loadPic(uiMgr.resBundle, imgPath.swordSubtitles);
            if (!this.isValid || this.hp <= 0 || version !== this.skillVersion || !this.swordsActive) return;
            if (!frame) { this.finishSwordRain(); return; }
            this.swordFrame = frame;
            this.swordRoot = new Node('boss1Swords');
            this.swordRoot.layer = this.node.layer;
            this.node.parent.addChild(this.swordRoot);
            // 剑的位置、速度和旋转使用世界坐标，不继承 Boss 的朝向或缩放。
            this.swordRoot.setWorldScale(1, 1, 1);
            this.swordRoot.setWorldRotation(Quat.IDENTITY);
            this.startSwordWave();
            if (gm.isGamePause) this.pauseSkillEffects();
        } catch (error) {
            console.warn('Boss1 剑弹幕资源加载失败', error);
            if (this.isValid && version === this.skillVersion && this.swordsActive) this.finishSwordRain();
        }
    }

    private startSwordWave(): void {
        this.skillStage = SkillStage.Start;
        this.playSkillOnce(Boss1SkillAnimName.skill1, () => {
            this.skillStage = SkillStage.Prepare;
            this.skillRemaining = this.swordConfig[3] + Math.random() * (this.swordConfig[4] - this.swordConfig[3]);
            this.playAnimation(Boss1SkillAnimName.skill2, true, true);
            this.spawnSwords();
            if (this.skillRemaining <= 0) this.releaseSwords();
        });
    }

    private spawnSwords(): void {
        for (let index = 0; index < this.swordConfig[0]; index++) {
            let sword = this.idleSwords.pop();
            if (!sword) {
                const node = new Node('sword');
                node.layer = this.node.layer;
                const transform = node.addComponent(UITransform);
                node.addComponent(Sprite).spriteFrame = this.swordFrame;
                this.swordRoot.addChild(node);
                sword = { node, transform, halfWidth: 0, halfHeight: 0, angle: 0,
                    direction: new Vec3(), flying: false, remainingDistance: 0 };
            }
            sword.angle = -90 + index * 360 / this.swordConfig[0];
            sword.flying = false;
            sword.remainingDistance = this.swordConfig[2];
            sword.node.active = true;
            this.swords.push(sword);
        }
        this.rotateSwords(0);
    }

    private rotateSwords(dt: number): void {
        const center = this.node.worldPosition;
        for (const sword of this.swords) {
            if (sword.flying) continue;
            sword.angle = (sword.angle - this.swordRotateSpeed * dt) % 360;
            const radians = sword.angle * Math.PI / 180;
            sword.direction.set(Math.cos(radians), Math.sin(radians), 0);
            sword.node.setWorldPosition(center.x + sword.direction.x * this.swordRadius,
                center.y + this.swordCenterOffsetY + sword.direction.y * this.swordRadius, center.z);
            // 原图朝下，补偿 90 度后剑尖始终朝外。
            sword.node.angle = sword.angle + 90;
        }
    }

    private releaseSwords(): void {
        this.skillStage = SkillStage.Release;
        this.playSkillOnce(Boss1SkillAnimName.skill3, () => {
            this.skillStage = SkillStage.Active;
            this.playAnimation(Boss1SkillAnimName.skill4, true, true);
            this.fireSwords();
        });
    }

    private fireSwords(): void {
        for (const sword of this.swords) {
            if (sword.flying) continue;
            const bounds = sword.transform.getBoundingBoxToWorld();
            sword.halfWidth = bounds.width / 2;
            sword.halfHeight = bounds.height / 2;
            sword.flying = true;
        }
        this.swordWave++;
        this.swordWaitingToSpawn = this.swordWave < this.swordConfig[1];
        this.skillRemaining = this.swordWaitingToSpawn ? 0.2 : this.swordConfig[2] / this.swordSpeed;
    }

    private updateSwords(dt: number): void {
        if (this.skillStage === SkillStage.Prepare) {
            const step = Math.min(Math.max(0, dt), this.skillRemaining);
            this.rotateSwords(step);
            this.skillRemaining = Math.max(0, this.skillRemaining - step);
            if (this.skillRemaining <= 1e-9) this.releaseSwords();
            return;
        }
        if (this.skillStage !== SkillStage.Active) return;
        let elapsed = Math.max(0, dt);
        while (this.skillStage === SkillStage.Active) {
            const step = Math.min(elapsed, this.skillRemaining);
            this.rotateSwords(step);
            this.moveFlyingSwords(step);
            this.skillRemaining = Math.max(0, this.skillRemaining - step);
            elapsed -= step;
            if (this.skillRemaining > 1e-9) return;
            if (this.swordWave >= this.swordConfig[1]) {
                this.clearSwords();
                this.finishSwordRain();
                return;
            }
            if (this.swordWaitingToSpawn) {
                this.spawnSwords();
                this.swordWaitingToSpawn = false;
                this.skillRemaining = this.swordConfig[5];
            } else {
                this.fireSwords();
            }
            if (elapsed <= 0 && this.skillRemaining > 1e-9) return;
        }
    }

    private moveFlyingSwords(dt: number): void {
        const player = playerMgr.playerComp;
        const playerBounds = player?.node?.isValid && player.node.activeInHierarchy && player.hp > 0
            ? player.hitArea?.getBoundingBoxToWorld() : null;
        let activeCount = 0;
        for (const sword of this.swords) {
            if (!sword.node.isValid) continue;
            if (!sword.flying) {
                this.swords[activeCount++] = sword;
                continue;
            }
            const distance = Math.min(this.swordSpeed * dt, sword.remainingDistance);
            sword.remainingDistance = Math.max(0, sword.remainingDistance - distance);
            const start = this.swordStart.set(sword.node.worldPosition);
            const end = this.swordEnd.set(start.x + sword.direction.x * distance,
                start.y + sword.direction.y * distance, start.z);
            sword.node.setWorldPosition(end);
            // 与普通子弹共用地图线段碰撞，防止高速移动穿过建筑。
            const blocked = this.gameComp?.isWorldSegmentBlocked(start.x, start.y, end.x, end.y);
            let hit = false;
            if (!blocked && playerBounds && player.node.isValid && player.node.activeInHierarchy && player.hp > 0) {
                const bounds = this.swordHitBounds;
                // 将玩家矩形扩张半个剑包围盒，再检查整帧路径，避免低帧率漏判。
                bounds.x = playerBounds.x - sword.halfWidth;
                bounds.y = playerBounds.y - sword.halfHeight;
                bounds.width = playerBounds.width + sword.halfWidth * 2;
                bounds.height = playerBounds.height + sword.halfHeight * 2;
                hit = this.swordPathHitsRect(start, end, bounds);
                if (hit) player.takeDamage(this.attackDamage, this);
            }
            if (!blocked && !hit && sword.remainingDistance > 1e-9) {
                this.swords[activeCount++] = sword;
                continue;
            }
            sword.node.active = false;
            if (this.idleSwords.length < 32) this.idleSwords.push(sword);
            else sword.node.destroy();
        }
        this.swords.length = activeCount;
    }

    private swordPathHitsRect(start: Vec3, end: Vec3, bounds: Rect): boolean {
        let enter = 0;
        let exit = 1;
        for (let axis = 0; axis < 2; axis++) {
            const origin = axis === 0 ? start.x : start.y;
            const delta = axis === 0 ? end.x - start.x : end.y - start.y;
            const min = axis === 0 ? bounds.xMin : bounds.yMin;
            const max = axis === 0 ? bounds.xMax : bounds.yMax;
            if (Math.abs(delta) < 1e-9) {
                if (origin < min || origin > max) return false;
                continue;
            }
            const a = (min - origin) / delta;
            const b = (max - origin) / delta;
            enter = Math.max(enter, Math.min(a, b));
            exit = Math.min(exit, Math.max(a, b));
            if (enter > exit) return false;
        }
        return true;
    }

    private clearSwords(): void {
        for (const sword of this.idleSwords) {
            if (sword.node.isValid) sword.node.destroy();
        }
        this.idleSwords.length = 0;
        for (const sword of this.swords) {
            if (!sword.node.isValid) continue;
            sword.node.active = false;
            sword.node.destroy();
        }
        this.swords.length = 0;
    }

    /** 蓄力、释放和收招期间均站定，禁止基类移动逻辑覆盖技能动画。 */
    protected chaseDuringSkill(_target: Vec3, _dt: number): void {}

    protected updateSkill(dt: number): void {
        if (this.swordsActive) { this.updateSwords(dt); return; }
        let elapsed = Math.max(0, dt);
        if (this.skillStage === SkillStage.Prepare) {
            const step = Math.min(elapsed, this.skillRemaining);
            this.skillRemaining = Math.max(0, this.skillRemaining - step);
            elapsed -= step;
            if (this.skillRemaining > 1e-9) return;
            this.startRelease();
            return;
        }
        if (this.skillStage !== SkillStage.Active) return;
        const step = Math.min(elapsed, this.skillRemaining);
        this.skillRemaining = Math.max(0, this.skillRemaining - step);
        this.tickRemaining -= step;
        while (this.tickRemaining <= 1e-9 && this.skillStage === SkillStage.Active) {
            this.tickRemaining += 0.1;
            this.damageInArea();
        }
        if (this.skillRemaining <= 1e-9) this.finishSwordRain();
    }

    /** 减伤只覆盖剑雨释放阶段，蓄力与收招不减伤。 */
    takeDamage(damage: number, source?: unknown, isReflected = false) {
        const actualDamage = !this.swordsActive && this.skillStage === SkillStage.Active ? damage * (1 - this.skillReduce) : damage;
        return super.takeDamage(actualDamage, source, isReflected);
    }

    private showRange(): void {
        this.rangeNode = instantiate(uiMgr.skillRangeRectPrefab);
        this.skillArea.node.addChild(this.rangeNode);
        this.rangeNode.layer = this.skillArea.node.layer;
        // UITransform 的矩形中心可能与节点原点不同。
        this.rangeNode.setPosition(
            (0.5 - this.skillArea.anchorX) * this.skillArea.width,
            (0.5 - this.skillArea.anchorY) * this.skillArea.height, 0);
        const controller = this.rangeNode.getComponent(skillRangeRectController)
            ?? this.rangeNode.addComponent(skillRangeRectController);
        controller.init(this.skillArea.width, this.skillArea.height, this.skillPrepare);
    }

    /** 单次动作按实际播放完成切换阶段，中断或重新释放后旧回调失效。 */
    private playSkillOnce(name: Boss1SkillAnimName, complete: () => void): void {
        const version = this.skillVersion;
        const stage = this.skillStage;
        let completed = false;
        const finish = () => {
            if (completed || !this.isValid || this.hp <= 0 || version !== this.skillVersion
                || this.skillStage !== stage) return;
            completed = true;
            complete();
        };
        const entry = this.playAnimation(name, false, true);
        if (entry) this.roleAnim.setTrackCompleteListener(entry, finish);
        else finish();
    }

    /** 预警填满后先播放释放动作，完成后进入剑雨持续阶段。 */
    private startRelease(): void {
        this.clearRange();
        this.skillStage = SkillStage.Release;
        this.playSkillOnce(Boss1SkillAnimName.skill3, () => this.startSwordRain());
    }

    private startSwordRain(): void {
        this.clearRange();
        this.skillStage = SkillStage.Active;
        audioMgr.playSceneLoop(this.node, audioPath.boss1Skill);
        this.skillRemaining = this.skillDuration;
        this.tickRemaining = 0.1;
        this.playAnimation(Boss1SkillAnimName.skill4, true, true);
        this.rainNode = instantiate(uiMgr.gameSpineItemPrefab);
        this.bottomEffect.addChild(this.rainNode);
        this.rainNode.layer = this.bottomEffect.layer;
        this.rainNode.setPosition(0, 0, 0);
        this.rainSkeleton = this.rainNode.getComponent(sp.Skeleton);
        if (this.rainSkeleton) void this.loadSwordRain(this.rainSkeleton, this.skillVersion);
    }

    private async loadSwordRain(skeleton: sp.Skeleton, version: number): Promise<void> {
        try {
            const loaded = await ccTools.loadSpine(skeleton, spinePath.swordRain);
            if (!loaded || !this.isValid || version !== this.skillVersion
                || this.skillStage !== SkillStage.Active || !skeleton.isValid) return;
            skeleton.timeScale = gm.isGamePause ? 0 : 1;
            skeleton.setAnimation(0, 'animation', true);
        } catch (error) {
            console.warn('Boss1 剑雨特效加载失败', error);
        }
    }

    /** 每 0.1 秒检查玩家受击区域，按剑雨范围结算一次伤害。 */
    private damageInArea(): void {
        const player = playerMgr.playerComp;
        if (!player?.node?.isValid || !player.node.activeInHierarchy || player.hp <= 0 || !player.hitArea) return;
        if (this.skillArea.getBoundingBoxToWorld().intersects(player.hitArea.getBoundingBoxToWorld())) {
            player.takeDamage(1 + this.attackDamage * 0.1, this);
        }
    }

    private finishSwordRain(): void {
        audioMgr.stopSceneLoop(this.node);
        this.clearRain();
        this.skillStage = SkillStage.Finish;
        this.playSkillOnce(Boss1SkillAnimName.skill5, () => {
            this.stopSkill();
            this.playAnimation(BossAnimName.idle, true, true);
        });
    }

    private clearRange(): void {
        if (this.rangeNode?.isValid) {
            this.rangeNode.active = false;
            this.rangeNode.destroy();
        }
        this.rangeNode = null;
    }

    private clearRain(): void {
        if (this.rainSkeleton?.isValid) {
            ccTools.cancelAssetLoad(this.rainSkeleton);
            this.rainSkeleton.clearTracks();
        }
        if (this.rainNode?.isValid) {
            this.rainNode.active = false;
            this.rainNode.destroy();
        }
        this.rainNode = null;
        this.rainSkeleton = null;
    }

    protected stopSkill(): void {
        super.stopSkill();
        this.resumeSkillEffects();
        this.skillVersion++;
        this.skillStage = SkillStage.None;
        this.skillRemaining = 0;
        this.tickRemaining = 0;
        this.clearSwords();
        if (this.swordRoot?.isValid) {
            this.swordRoot.active = false;
            this.swordRoot.destroy();
        }
        this.swordRoot = null;
        this.swordFrame = null;
        this.swordConfig = null;
        this.swordsActive = false;
        this.swordWave = 0;
        this.swordWaitingToSpawn = false;
        this.clearRange();
        this.clearRain();
    }

    private pauseSkillEffects(): void {
        if (!this.isUsingSkill) return;
        if (this.roleAnim?.isValid && this.pausedRoleSpeed === null) {
            this.pausedRoleSpeed = this.roleAnim.timeScale;
            this.roleAnim.timeScale = 0;
        }
        if (this.rainSkeleton?.isValid) this.rainSkeleton.timeScale = 0;
        const bg = this.rangeNode?.getChildByName('bg')?.getComponent(UITransform);
        if (bg) Tween.pauseAllByTarget(bg);
    }

    private resumeSkillEffects(): void {
        if (this.roleAnim?.isValid && this.pausedRoleSpeed !== null) this.roleAnim.timeScale = this.pausedRoleSpeed;
        this.pausedRoleSpeed = null;
        if (this.rainSkeleton?.isValid) this.rainSkeleton.timeScale = 1;
        const bg = this.rangeNode?.getChildByName('bg')?.getComponent(UITransform);
        if (bg) Tween.resumeAllByTarget(bg);
    }

    protected onDisable(): void {
        this.stopSkill();
        super.onDisable();
    }

    protected onDestroy(): void {
        gm.Event?.off(GameEvent.gamePause, this.pauseSkillEffects, this);
        gm.Event?.off(GameEvent.gameResume, this.resumeSkillEffects, this);
        this.stopSkill();
        super.onDestroy();
    }
}
