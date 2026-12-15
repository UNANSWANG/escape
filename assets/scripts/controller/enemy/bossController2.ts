import { audioPath, imgPath } from '../../manager/pathConfig';
import { audioMgr } from '../../manager/audioManager';
import { _decorator, Animation, AnimationClip, Color, Graphics, instantiate, Node, Sprite, SpriteFrame, Tween, UITransform, Vec3 } from 'cc';
import { BossAnimName, bossBaseController } from './bossBaseController';
import { bossConfig } from '../../json/jsonBoss';
import { commonConfig } from '../../json/jsonCommon';
import { GameEvent } from '../../manager/configData';
import { gm } from '../../manager/gm';
import { playerMgr } from '../../manager/playerManager';
import { uiMgr } from '../../manager/UIManager';
import { skillRangeRectLeftController } from '../indicator/skillRangeRectLeftController';
import { skillRangeCircleController } from '../indicator/skillRangeCircleController';
import { bossLevelConfig } from '../../json/jsonBossLevel';
import { pData } from '../../manager/playerData';
import { ccResTools } from '../../extention/resTools';
const { ccclass } = _decorator;

/** 本 Boss 专属技能动画。 */
enum Boss2SkillAnimName {
    /** 技能起手：原地播放一次，完成后进入蓄力并显示范围预警。 */
    skill1 = 'skill1',
    /** 蓄力及吐息：循环播放。 */
    skill2 = 'skill2',
    /** 技能收招：吐息结束后播放一次，完成后恢复待机。 */
    skill3 = 'skill3',
}

enum SkillStage { None, Start, Prepare, Active, Finish }

interface IceAttack {
    node: Node;
    range: Node;
    warning: UITransform;
    target: Vec3;
    spawnTime: number;
}

@ccclass('bossController2')
export class bossController2 extends bossBaseController {
    id = 2;
    protected skillCount = 2;
    private iceConfig: [number, number, number, number, number, number] = null;
    private iceFrame: SpriteFrame = null;
    private iceActive = false;
    private iceWave = 0;
    private iceSpawned = 0;
    private iceElapsed = 0;
    private iceWaiting = false;
    private readonly iceCenter = new Vec3();
    private readonly iceWaveTarget = new Vec3();
    private iceAttacks: IceAttack[] = [];
    private readonly idleIceAttacks: IceAttack[] = [];
    private skillStage = SkillStage.None;
    private chargeTime = 0;
    private duration = 0;
    private turnSpeed = 0;
    private remaining = 0;
    private tickRemaining = 0;
    private skillVersion = 0;
    private direction = 0;
    private skillRoot: Node = null;
    private rangeNode: Node = null;
    private breathNode: Node = null;
    private damageArea: UITransform = null;
    private pausedRoleSpeed: number = null;
    private readonly beadPosition = new Vec3();
    private readonly playerLocal = new Vec3();
    /** 吐息 SAT 检测复用角点，避免每次伤害结算创建向量和投影数组。 */
    private readonly breathCorners = [new Vec3(), new Vec3(), new Vec3(), new Vec3()];

    get isUsingSkill(): boolean { return this.skillStage !== SkillStage.None; }

    protected onLoad(): void {
        super.onLoad();
        gm.Event?.on(GameEvent.gamePause, this.pauseSkill, this);
        gm.Event?.on(GameEvent.gameResume, this.resumeSkill, this);
    }

    protected initData(): void {
        super.initData();
        const data = bossConfig.getDataById(this.id);
        this.chargeTime = Number.isFinite(data?.chargeTime) ? Math.max(0, data.chargeTime) : 0;
        this.duration = Number.isFinite(data?.duration) ? Math.max(0, data.duration) : 0;
        const speed = commonConfig.getValueNumber('boss2SkillSpeed');
        this.turnSpeed = Number.isFinite(speed) ? Math.max(0, speed) : 0;
    }

    protected startSkill0(): boolean {
        if (this.isUsingSkill || this.duration <= 0 || !this.roleAnim?.findBone('bead')
            || !uiMgr.skillRangeRectLeftPrefab || !uiMgr.dragonBreathPrefab) return false;
        this.clearNavigationPath();
        this.skillVersion++;
        this.skillStage = SkillStage.Start;
        this.playOnce(Boss2SkillAnimName.skill1, () => this.startPrepare());
        return true;
    }

    protected startSkill1(): boolean {
        const config = JSON.parse(bossLevelConfig.getDataByBossIdAndType(this.id, pData.selectMapData[1])?.skill2Config);
        if (this.isUsingSkill || !Array.isArray(config) || config.length !== 6
            || !config.every(value => Number.isFinite(value))
            || config[0] <= 0 || config[1] <= 0 || config[2] <= 0
            || config[3] < 1 || config[4] < 1 || config[5] < 0
            || !uiMgr.skillRangeCirclePrefab || !this.node.parent) return false;
        this.iceConfig = [config[0], config[1], config[2], config[3], config[4], config[5]];
        this.clearNavigationPath();
        this.skillVersion++;
        this.iceActive = true;
        this.skillStage = SkillStage.Start;
        this.playOnce(Boss2SkillAnimName.skill1, () => {
            this.playAnimation(Boss2SkillAnimName.skill2, true, true);
            this.skillRoot = new Node('iceRainSkill');
            this.skillRoot.layer = this.node.layer;
            this.node.parent.addChild(this.skillRoot);
            this.skillRoot.setWorldPosition(this.node.worldPosition);
            this.iceCenter.set(this.node.worldPosition);
            const circle = new Node('skillRange');
            circle.layer = this.node.layer;
            this.skillRoot.addChild(circle);
            const graphics = circle.addComponent(Graphics);
            graphics.lineWidth = 8;
            graphics.strokeColor = new Color('#8C1B1B');
            graphics.circle(0, 0, this.iceConfig[0]);
            graphics.stroke();
            void this.startIceRain(this.skillVersion);
        });
        return true;
    }

    private async startIceRain(version: number): Promise<void> {
        try {
            const frame = await ccResTools.loadPic(uiMgr.resBundle, imgPath.iceSubtitles);
            if (!this.isValid || this.hp <= 0 || version !== this.skillVersion || !this.iceActive) return;
            if (!frame) {
                this.finishBreath();
                return;
            }
            this.iceFrame = frame;
            this.skillStage = SkillStage.Active;
            this.iceWave = 0;
            this.startIceWave();
            if (gm.isGamePause) this.pauseSkill();
        } catch (error) {
            console.warn('Boss2 冰锥资源加载失败', error);
            if (this.isValid && version === this.skillVersion && this.iceActive) this.finishBreath();
        }
    }

    private randomIceTarget(center: Vec3, radius: number, target: Vec3): Vec3 {
        const angle = Math.random() * Math.PI * 2;
        const distance = Math.sqrt(Math.random()) * radius;
        return target.set(center.x + Math.cos(angle) * distance, center.y + Math.sin(angle) * distance, center.z);
    }

    private startIceWave(): void {
        this.iceWave++;
        this.iceSpawned = 0;
        this.iceElapsed = 0;
        this.iceWaiting = false;
        const player = playerMgr.playerComp;
        const position = player?.node?.worldPosition;
        const radius = this.iceConfig[0];
        if (player?.node?.isValid && player.node.activeInHierarchy && player.hp > 0
            && (position.x - this.iceCenter.x) ** 2 + (position.y - this.iceCenter.y) ** 2 <= radius ** 2) {
            this.iceWaveTarget.set(position);
        } else {
            this.randomIceTarget(this.iceCenter, radius, this.iceWaveTarget);
        }
        this.spawnIceAttack();
    }

    private spawnIceAttack(): void {
        let attack = this.idleIceAttacks.pop();
        if (!attack) {
            const range = instantiate(uiMgr.skillRangeCirclePrefab);
            this.skillRoot.addChild(range);
            const controller = range.getComponent(skillRangeCircleController) ?? range.addComponent(skillRangeCircleController);
            controller.init(this.iceConfig[1], 0);
            const node = new Node('ice');
            node.layer = this.node.layer;
            node.addComponent(UITransform).setAnchorPoint(0.5, 0);
            node.addComponent(Sprite).spriteFrame = this.iceFrame;
            this.skillRoot.addChild(node);
            attack = { node, range, warning: range.getChildByName('bg')?.getComponent(UITransform),
                target: new Vec3(), spawnTime: 0 };
        }
        const target = attack.target;
        if (this.iceSpawned === 0) target.set(this.iceWaveTarget);
        else this.randomIceTarget(this.iceWaveTarget, this.iceConfig[1] * 3, target);
        const offsetX = target.x - this.iceCenter.x;
        const offsetY = target.y - this.iceCenter.y;
        const distance = Math.sqrt(offsetX * offsetX + offsetY * offsetY);
        if (distance > this.iceConfig[0]) {
            target.set(this.iceCenter.x + offsetX / distance * this.iceConfig[0],
                this.iceCenter.y + offsetY / distance * this.iceConfig[0], target.z);
        }
        const { node, range } = attack;
        range.setWorldPosition(target);
        attack.warning?.setContentSize(0, 0);
        node.setWorldPosition(target.x, target.y + 400, target.z);
        node.setScale(0, 0, 1);
        node.active = true;
        range.active = true;
        attack.spawnTime = this.iceSpawned * 0.3;
        this.iceAttacks.push(attack);
        this.iceSpawned++;
    }

    private updateIceRain(dt: number): void {
        let elapsed = Math.max(0, dt);
        while (this.skillStage === SkillStage.Active) {
            if (this.iceWaiting) {
                const step = Math.min(elapsed, this.remaining);
                this.remaining = Math.max(0, this.remaining - step);
                elapsed -= step;
                if (this.remaining > 1e-9) return;
                this.startIceWave();
            }
            const attackDuration = 0.3 + this.iceConfig[2];
            const waveDuration = (this.iceConfig[3] - 1) * 0.3 + attackDuration;
            const step = Math.min(elapsed, waveDuration - this.iceElapsed);
            this.iceElapsed += step;
            elapsed -= step;
            while (this.iceSpawned < this.iceConfig[3] && this.iceSpawned * 0.3 <= this.iceElapsed + 1e-9) {
                this.spawnIceAttack();
            }
            let activeCount = 0;
            for (const attack of this.iceAttacks) {
                const age = this.iceElapsed - attack.spawnTime;
                const warningSize = Math.max(0, this.iceConfig[1] * 2 - 2)
                    * Math.min(1, Math.max(0, age / attackDuration));
                attack.warning?.setContentSize(warningSize, warningSize);
                const scale = Math.min(1, Math.max(0, age / 0.3));
                attack.node.setScale(scale, scale, 1);
                const progress = Math.min(1, Math.max(0, (age - 0.3) / this.iceConfig[2]));
                const fallProgress = progress * progress;
                attack.node.setWorldPosition(attack.target.x, attack.target.y + 400 * (1 - fallProgress), attack.target.z);
                if (age + 1e-9 < attackDuration) {
                    this.iceAttacks[activeCount++] = attack;
                    continue;
                }
                this.damageIceTarget(attack.target);
                attack.range.active = false;
                attack.node.active = false;
                if (this.idleIceAttacks.length < 16) this.idleIceAttacks.push(attack);
                else {
                    attack.range.destroy();
                    attack.node.destroy();
                }
            }
            this.iceAttacks.length = activeCount;
            if (this.iceElapsed + 1e-9 < waveDuration) return;
            if (this.iceWave >= this.iceConfig[4]) {
                this.finishBreath();
                return;
            }
            this.iceWaiting = true;
            this.remaining = this.iceConfig[5];
            if (elapsed <= 0) return;
        }
    }

    private damageIceTarget(target: Vec3): void {
        const player = playerMgr.playerComp;
        if (!player?.node?.isValid || !player.node.activeInHierarchy || player.hp <= 0 || !player.hitArea) return;
        const bounds = player.hitArea.getBoundingBoxToWorld();
        const dx = target.x - Math.max(bounds.xMin, Math.min(target.x, bounds.xMax));
        const dy = target.y - Math.max(bounds.yMin, Math.min(target.y, bounds.yMax));
        if (dx * dx + dy * dy <= this.iceConfig[1] ** 2) player.takeDamage(this.attackDamage * 1.5, this);
    }

    protected chaseDuringSkill(_target: Vec3, _dt: number): void {}

    protected lateUpdate(): void {
        if (!gm.isGamePause && !this.iceActive && (this.skillStage === SkillStage.Prepare || this.skillStage === SkillStage.Active)) {
            this.updateAim(0);
        }
    }

    private playOnce(name: Boss2SkillAnimName, complete: () => void): void {
        const version = this.skillVersion;
        const stage = this.skillStage;
        let completed = false;
        const finish = () => {
            if (completed || !this.isValid || this.hp <= 0 || this.skillVersion !== version
                || this.skillStage !== stage) return;
            completed = true;
            complete();
        };
        const entry = this.playAnimation(name, false, true);
        if (entry) this.roleAnim.setTrackCompleteListener(entry, finish);
        else finish();
    }

    private startPrepare(): void {
        this.skillStage = SkillStage.Prepare;
        this.remaining = this.chargeTime;
        this.playAnimation(Boss2SkillAnimName.skill2, true, true);
        this.skillRoot = new Node('dragonBreathSkill');
        this.skillRoot.layer = this.node.layer;
        this.skillRoot.addComponent(UITransform);
        this.node.addChild(this.skillRoot);
        const area = uiMgr.dragonBreathPrefab.data.getChildByName('skillArea')?.getComponent(UITransform);
        if (!area) {
            this.stopSkill();
            this.playAnimation(BossAnimName.idle, true, true);
            return;
        }
        this.rangeNode = instantiate(uiMgr.skillRangeRectLeftPrefab);
        this.skillRoot.addChild(this.rangeNode);
        // skillRoot 已同步到 bead，指示器以左侧中点为起点，无需矩形中心偏移。
        this.rangeNode.setPosition(0, 0, 0);
        const controller = this.rangeNode.getComponent(skillRangeRectLeftController)
            ?? this.rangeNode.addComponent(skillRangeRectLeftController);
        controller.init(area.width, area.height, this.chargeTime);
        this.updateAim(0, true);
        if (this.remaining <= 0) this.startBreath();
    }

    protected updateSkill(dt: number): void {
        if (this.iceActive) {
            if (this.skillStage === SkillStage.Active) this.updateIceRain(dt);
            return;
        }
        if (this.skillStage !== SkillStage.Prepare && this.skillStage !== SkillStage.Active) return;
        let elapsed = Math.max(0, dt);
        if (this.skillStage === SkillStage.Prepare) {
            const step = Math.min(elapsed, this.remaining);
            this.updateAim(step);
            this.remaining = Math.max(0, this.remaining - step);
            elapsed -= step;
            if (this.remaining > 1e-9) return;
            this.startBreath();
        }
        if (this.skillStage !== SkillStage.Active) return;
        while (elapsed > 0 && this.remaining > 1e-9) {
            const step = Math.min(elapsed, this.remaining, this.tickRemaining);
            this.updateAim(step);
            this.remaining = Math.max(0, this.remaining - step);
            this.tickRemaining -= step;
            elapsed -= step;
            if (this.tickRemaining <= 1e-9) {
                this.tickRemaining = 0.2;
                this.damagePlayer();
            }
        }
        if (this.remaining <= 1e-9) this.finishBreath();
    }

    private updateAim(dt: number, immediate = false): void {
        const bone = this.roleAnim?.findBone('bead');
        const roleTransform = this.roleAnim?.node.getComponent(UITransform);
        const transform = this.node.getComponent(UITransform);
        if (!bone || !roleTransform || !transform || !this.skillRoot?.isValid) return;
        roleTransform.convertToWorldSpaceAR(this.beadPosition.set(bone.worldX, bone.worldY, 0), this.beadPosition);
        transform.convertToNodeSpaceAR(this.beadPosition, this.beadPosition);
        this.skillRoot.setPosition(this.beadPosition);
        const player = playerMgr.playerComp;
        if (player?.node?.isValid && player.hp > 0) {
            transform.convertToNodeSpaceAR(player.node.worldPosition, this.playerLocal);
            const dx = this.playerLocal.x - this.beadPosition.x;
            const dy = this.playerLocal.y - this.beadPosition.y;
            if (dx * dx + dy * dy > 1e-9) {
                const target = Math.atan2(dy, dx) * 180 / Math.PI;
                const delta = ((target - this.direction) % 360 + 540) % 360 - 180;
                const step = this.turnSpeed * dt;
                this.direction = immediate ? target : this.direction + Math.max(-step, Math.min(step, delta));
                this.direction = ((this.direction % 360) + 360) % 360;
            }
        }
        this.skillRoot.angle = this.direction;
    }

    private startBreath(): void {
        this.skillStage = SkillStage.Active;
        audioMgr.playSceneLoop(this.node, audioPath.boss2Skill);
        this.remaining = this.duration;
        this.tickRemaining = 0.2;
        if (this.rangeNode?.isValid) {
            this.rangeNode.active = false;
            this.rangeNode.destroy();
        }
        this.rangeNode = null;
        this.breathNode = instantiate(uiMgr.dragonBreathPrefab);
        this.skillRoot.addChild(this.breathNode);
        this.breathNode.setPosition(0, 0, 0);
        this.damageArea = this.breathNode.getChildByName('skillArea')?.getComponent(UITransform);
        const animation = this.breathNode.getComponent(Animation);
        const clip = animation?.defaultClip;
        if (clip) {
            animation.getState(clip.name).wrapMode = AnimationClip.WrapMode.Loop;
            animation.play(clip.name);
        }
    }

    private damagePlayer(): void {
        const player = playerMgr.playerComp;
        if (!player?.node?.isValid || !player.node.activeInHierarchy || player.hp <= 0 || !player.hitArea) return;
        const area = this.damageArea;
        if (!area?.isValid || !player.hitArea.isValid) return;
        const bounds = player.hitArea.getBoundingBoxToWorld();
        const corners = this.breathCorners;
        corners[0].set(bounds.xMin, bounds.yMin, 0);
        corners[1].set(bounds.xMax, bounds.yMin, 0);
        corners[2].set(bounds.xMax, bounds.yMax, 0);
        corners[3].set(bounds.xMin, bounds.yMax, 0);
        for (const point of corners) area.convertToNodeSpaceAR(point, point);
        const minX = -area.anchorX * area.width;
        const maxX = minX + area.width;
        const minY = -area.anchorY * area.height;
        const maxY = minY + area.height;
        for (let index = 0; index < 4; index++) {
            let axisX = index === 0 ? 1 : 0;
            let axisY = index === 1 ? 1 : 0;
            if (index >= 2) {
                const corner = corners[index === 2 ? 1 : 3];
                axisX = -(corner.y - corners[0].y);
                axisY = corner.x - corners[0].x;
            }
            let playerMin = Infinity;
            let playerMax = -Infinity;
            for (const point of corners) {
                const projection = point.x * axisX + point.y * axisY;
                playerMin = Math.min(playerMin, projection);
                playerMax = Math.max(playerMax, projection);
            }
            const areaMin = (axisX >= 0 ? minX : maxX) * axisX + (axisY >= 0 ? minY : maxY) * axisY;
            const areaMax = (axisX >= 0 ? maxX : minX) * axisX + (axisY >= 0 ? maxY : minY) * axisY;
            if (playerMax < areaMin || areaMax < playerMin) return;
        }
        player.takeDamage(1 + this.attackDamage * 0.1, this);
    }

    private finishBreath(): void {
        audioMgr.stopSceneLoop(this.node);
        this.clearEffects();
        this.skillStage = SkillStage.Finish;
        this.playOnce(Boss2SkillAnimName.skill3, () => {
            this.stopSkill();
            this.playAnimation(BossAnimName.idle, true, true);
        });
    }

    private clearEffects(): void {
        this.breathNode?.getComponent(Animation)?.stop();
        if (this.skillRoot?.isValid) {
            this.skillRoot.active = false;
            this.skillRoot.destroy();
        }
        this.skillRoot = null;
        this.rangeNode = null;
        this.breathNode = null;
        this.damageArea = null;
        this.iceAttacks.length = 0;
        this.idleIceAttacks.length = 0;
    }

    protected stopSkill(): void {
        super.stopSkill();
        this.resumeSkill();
        this.skillVersion++;
        this.skillStage = SkillStage.None;
        this.iceActive = false;
        this.iceFrame = null;
        this.remaining = 0;
        this.tickRemaining = 0;
        this.clearEffects();
    }

    private pauseSkill(): void {
        if (!this.isUsingSkill) return;
        if (this.roleAnim?.isValid && this.pausedRoleSpeed === null) {
            this.pausedRoleSpeed = this.roleAnim.timeScale;
            this.roleAnim.timeScale = 0;
        }
        const sprite = this.rangeNode?.getChildByName('bg')?.getComponent(Sprite);
        if (sprite) Tween.pauseAllByTarget(sprite);
        this.breathNode?.getComponent(Animation)?.pause();
    }

    private resumeSkill(): void {
        if (this.roleAnim?.isValid && this.pausedRoleSpeed !== null) this.roleAnim.timeScale = this.pausedRoleSpeed;
        this.pausedRoleSpeed = null;
        const sprite = this.rangeNode?.getChildByName('bg')?.getComponent(Sprite);
        if (sprite) Tween.resumeAllByTarget(sprite);
        this.breathNode?.getComponent(Animation)?.resume();
    }

    protected onDisable(): void {
        this.stopSkill();
        super.onDisable();
    }

    protected onDestroy(): void {
        gm.Event?.off(GameEvent.gamePause, this.pauseSkill, this);
        gm.Event?.off(GameEvent.gameResume, this.resumeSkill, this);
        this.stopSkill();
        super.onDestroy();
    }
}
