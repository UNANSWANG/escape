import { audioPath } from '../../manager/pathConfig';
import { audioMgr } from '../../manager/audioManager';
import { _decorator, CCFloat, CCInteger, Color, Component, Graphics, Label, Node, sp, Sprite, Tween, tween, UITransform, Vec3 } from 'cc';
import { EDITOR, PREVIEW } from 'cc/env';
import { bossConfig } from '../../json/jsonBoss';
import { commonConfig } from '../../json/jsonCommon';
import { bossLevelConfig, JsonBossLevelData } from '../../json/jsonBossLevel';
import { getItemDataByItemId } from '../../json/jsonItemData';
import { weaponsConfig } from '../../json/jsonWeapons';
import { uiMgr } from '../../manager/UIManager';
import { BossBookState, enemyCommonConfig, GameEvent, gmConfig } from '../../manager/configData';
import { gm } from '../../manager/gm';
import { playerMgr } from '../../manager/playerManager';
import { pData } from '../../manager/playerData';
import { UIGame } from '../../UIPage/UIGame';
import { StaticCollisionMover } from '../staticCollisionMover';
const { ccclass, executeInEditMode, property } = _decorator;

/** Boss 通用动画名称。 */
export enum BossAnimName {
    /** 待机。 */
    idle = 'idle',
    /** 移动。 */
    move = 'move',
    /** 普通攻击。 */
    attack = 'attack',
    /** 死亡。 */
    die = 'die',
}

/** Boss 行为状态。 */
export enum BossState {
    /** 定点站岗。 */
    Patrol,
    /** 追击或攻击。 */
    Chase,
    /** 返回出生点，途中不追击。 */
    Return,
}

/** Boss 通用行为基类，子类通过 id 选择配置。 */
@ccclass('bossBaseController')
@executeInEditMode
export class bossBaseController extends Component {
    private rangeGraphics: Graphics = null;
    private isFocusedInEditor = false;

    @property({ type: CCFloat, visible: false })
    private _previewRadius = 800;

    @property({ type: CCFloat, displayName: '显示范围半径', tooltip: '仅用于编辑器选中时显示圆形范围，不影响 Boss 行为' })
    get previewRadius() {
        return this._previewRadius;
    }

    set previewRadius(value: number) {
        this._previewRadius = Number.isFinite(value) ? Math.max(0, value) : 0;
        this.refreshRangePreview();
    }

    onFocusInEditor() {
        if (!EDITOR || PREVIEW) return;
        this.isFocusedInEditor = true;
        this.refreshRangePreview();
    }

    onLostFocusInEditor() {
        this.isFocusedInEditor = false;
        this.hideRangePreview();
    }

    protected onDisable() {
        this.unschedule(this.animateHpLoss);
        audioMgr.stopSceneLoop(this.node);
        this.isFocusedInEditor = false;
        this.hideRangePreview();
        if (!EDITOR || PREVIEW) gm.Event?.emit(GameEvent.bossChaseChanged, this, false);
    }

    private refreshRangePreview() {
        if (!EDITOR || PREVIEW || !this.isFocusedInEditor) return;
        if (this.previewRadius <= 0) {
            this.hideRangePreview();
            return;
        }
        this.rangeGraphics = this.rangeGraphics ?? this.addComponent(Graphics);
        this.rangeGraphics.enabled = true;
        this.rangeGraphics.clear();
        this.rangeGraphics.lineWidth = 6;
        this.rangeGraphics.strokeColor = new Color(89, 0, 255, 220);
        this.rangeGraphics.circle(0, 0, this.previewRadius);
        this.rangeGraphics.stroke();
    }

    private hideRangePreview() {
        if (!this.rangeGraphics) return;
        this.rangeGraphics.clear();
        this.rangeGraphics.enabled = false;
        this.rangeGraphics.destroy();
        this.rangeGraphics = null;
    }

    /** Boss 表编号，由子类指定。 */
    id = 0;

    protected fallbackCombatConfigId?: number;

    /** 攻击间隔（秒） */
    attackInterval = 1;

    /** 怒气上限，从 boss 表的 rage 读取。 */
    maxRage = 100;
    /** Full rage casts a skill as soon as the normal attack animation is finished. */
    rage = 0;
    /** 技能数量。 */
    protected skillCount = 1;
    /** 当前待释放的技能索引，从 0 开始。 */
    protected currentSkillIndex = 0;

    /** 当前游戏页。 */
    gameComp: UIGame = null;
    /** Boss 本体动画。 */
    roleAnim: sp.Skeleton = null;
    /** Dedicated damage bounds, cached from hitArea. */
    hitArea: UITransform = null;
    /** 通用特效挂点，在加载时缓存，初始化时恢复显示。 */
    effectNode: Node = null;
    /** Boss 底部特效节点。 */
    bottomEffect: Node = null;
    /** 最大血量。 */
    maxHp = 0;
    /** 当前血量。 */
    hp = 0;
    /** 普通攻击伤害。 */
    attackDamage = 0;
    /** 每秒移动距离。 */
    moveSpeed = 0;
    /** 攻击距离及半圆伤害半径。 */
    attackDistance = 0;
    /** 站岗检测半径，以出生点为圆心。 */
    chaseRange = 0;
    /** 追击有效半径，以出生点为圆心。 */
    validRange = 0;
    /** 当前行为状态。 */
    private _bossState = BossState.Patrol;
    protected get bossState() { return this._bossState; }
    protected set bossState(state: BossState) {
        if (this._bossState === state) return;
        this._bossState = state;
        gm.Event?.emit(GameEvent.bossChaseChanged, this, state === BossState.Chase);
    }
    /** 固定出生点（世界坐标）。 */
    protected readonly patrolOrigin = new Vec3();
    /** 名称标签。 */
    protected roleNameLab: Label = null;
    /** 血条根节点。 */
    protected hpNode: Node = null;
    /** 当前血条。 */
    protected hpBar: Sprite = null;
    /** 血条虚影。 */
    protected baseHp: Sprite = null;
    /** 怒气条根节点。 */
    protected angerNode: Node = null;
    /** 怒气进度条。 */
    protected angerBar: Sprite = null;
    /** 怒气虚影，消耗后缓动追赶。 */
    protected angerBase: Sprite = null;
    /** 脚底碰撞区域。 */
    protected moveCollider: UITransform = null;
    /** 静态碰撞移动器。 */
    private collisionMover = new StaticCollisionMover();
    /** 碰撞后的实际位移。 */
    private actualMove = new Vec3();
    /** 世界坐标寻路路线。 */
    private navigationPath: Vec3[] = [];
    /** 当前路点下标。 */
    private navigationIndex = 0;
    /** 上次寻路目标。 */
    private navigationTarget = new Vec3(Number.NaN, Number.NaN, 0);
    /** 寻路刷新剩余时间。 */
    private navigationReplanRemaining = 0;
    /** 攻击冷却剩余时间。 */
    private attackCooldown = 0;
    /** 攻击动画是否正在播放；播放期间禁止移动和再次攻击。 */
    private attackAnimationPlaying = false;
    private isInAttackRange = false;
    /** 当前动画名称。 */
    private currentAnim: string = '';
    /** 水平朝向：1 向右，-1 向左。 */
    private facingX = -1;
    /** 是否初始化成功。 */
    private initialized = false;
    /** 本局地图难度对应的 Boss 属性及奖励配置。 */
    private bossLevelData: JsonBossLevelData = null;
    /** 返回、站岗恢复的累计秒数。 */
    private recoveryElapsed = 0;
    /** 追击期间自然增怒的累计秒数。 */
    private rageRegenElapsed = 0;

    /** 缓存节点并监听表格加载。 */
    protected onLoad(): void {
        if (EDITOR && !PREVIEW) return;
        this.cacheCombatNodes();
        this.effectNode = this.node.getChildByName('effectNode');
        this.bottomEffect = this.node.getChildByName('bottomEffect');
        if (!this.effectNode) {
            this.effectNode = new Node('effectNode');
            this.effectNode.layer = this.node.layer;
            this.node.addChild(this.effectNode);
        }
        this.roleNameLab = (this.node.getChildByName('nameLab') ?? this.node.getChildByName('roleNameLab'))?.getComponent(Label);
        this.angerNode = this.node.getChildByName('angerNode');
        this.angerBar = this.angerNode?.getChildByName('bar')?.getComponent(Sprite);
        this.angerBase = this.angerNode?.getChildByName('base')?.getComponent(Sprite);
        this.refreshRage(true);
        gm.Event.on(GameEvent.loadTable, this.onTableLoad, this);
    }

    protected cacheCombatNodes(): void {
        this.roleAnim = (this.node.getChildByName('anim') ?? this.node.getChildByName('roleAnim'))?.getComponent(sp.Skeleton);
        this.hitArea = this.node.getChildByName('hitArea')?.getComponent(UITransform);
        this.hpNode = this.node.getChildByName('hpNode');
        this.hpBar = this.hpNode?.getChildByName('bar')?.getComponent(Sprite);
        this.baseHp = this.hpNode?.getChildByName('base')?.getComponent(Sprite);
        this.moveCollider = this.node.getChildByName('colliderBox')?.getComponent(UITransform);
        this.facingX = this.roleAnim?.node.scale.x < 0 ? 1 : -1;
    }

    /** 移除监听并停止缓动。 */
    protected onDestroy(): void {
        audioMgr.stopSceneLoop(this.node);
        this.hideRangePreview();
        if (EDITOR && !PREVIEW) return;
        gm.Event?.emit(GameEvent.bossChaseChanged, this, false);
        gm.Event.off(GameEvent.loadTable, this.onTableLoad, this);
        if (this.baseHp) Tween.stopAllByTarget(this.baseHp);
        if (this.angerBase) Tween.stopAllByTarget(this.angerBase);
    }

    /** 设置出生位置后调用初始化。 */
    init(comp: UIGame) {
        this.gameComp = comp;
        this.initData();
        this.patrolOrigin.set(this.node.worldPosition);
        this.attackCooldown = 0;
        this.attackAnimationPlaying = false;
        this.isInAttackRange = false;
        this.rage = 0;
        this.currentSkillIndex = 0;
        this.recoveryElapsed = 0;
        this.rageRegenElapsed = 0;
        this.refreshRage();
        this.stopSkill();
        this.effectNode?.children.forEach((child) => { child.active = false; });
        if (this.effectNode) this.effectNode.active = true;
        if (this.roleAnim) this.roleAnim.node.active = true;
        this.currentAnim = '';
        this.clearNavigationPath();
        this.bossState = BossState.Patrol;
        this.initialized = this.applyBossData(true);
        if (this.hpNode) this.hpNode.active = true;
        if (this.angerNode) this.angerNode.active = true;
        if (this.roleNameLab) this.roleNameLab.node.active = true;
        this.playAnimation(BossAnimName.idle);
    }

    /** 初始化子类专属数据，由具体 Boss 重写。 */
    protected initData(): void {}

    /** 读取配置，resetHp 决定是否回满血。 */
    private applyBossData(resetHp: boolean) {
        const bossData = bossConfig.getDataById(this.id);
        const fallbackId = this.fallbackCombatConfigId;
        const data = bossData ?? bossConfig.getDataById(fallbackId);
        this.bossLevelData = null;
        if (!data) {
            console.warn('boss 表中找不到配置，id=' + this.id);
            return false;
        }
        const difficultyType = pData.selectMapData[1];
        const bossLevelData = bossLevelConfig.getDataByBossIdAndType(this.id, difficultyType);
        const levelData = bossLevelData ?? bossLevelConfig.getDataByBossIdAndType(fallbackId, difficultyType);
        if (!levelData) {
            console.warn(`bossLevel 表中找不到配置，bossId=${this.id}, type=${difficultyType}`);
            return false;
        }
        this.bossLevelData = bossLevelData;
        // 每次从等级表原始值计算，避免配置刷新时重复叠乘。
        const guidePercent = commonConfig.getValueNumber('guideBossPercent');
        const statScale = this.gameComp?.isInGuideLevel && Number.isFinite(guidePercent)
            ? Math.max(0, guidePercent) / 100 : 1;
        this.maxHp = Math.max(1, (Number(levelData.hp) || 1) * statScale);
        this.hp = resetHp ? this.maxHp : Math.min(this.hp, this.maxHp);
        this.attackDamage = Math.max(0, (Number(levelData.attack) || 0) * statScale);
        this.moveSpeed = Math.max(0, Number(data.speed) || 0);
        this.attackDistance = Math.max(0, Number(data.attackDistance) || 0);
        const interval = Number(data.attackInterval);
        this.attackInterval = Number.isFinite(interval) && interval > 0 ? Math.max(0.01, interval) : 1;
        this.chaseRange = Math.max(0, Number(data.chaseRange) || 0);
        this.validRange = Math.max(0, Number(data.validRange) || 0);
        const maxRage = Number(data.rage);
        this.maxRage = Number.isFinite(maxRage) && maxRage > 0 ? maxRage : 100;
        this.rage = Math.max(0, Math.min(this.rage, this.maxRage));
        this.refreshRage();
        if (this.roleNameLab) this.roleNameLab.string = bossData?.name ?? this.node.name;
        this.refreshHp(true);
        return true;
    }

    /** 刷新 Boss 配置和路线。 */
    private onTableLoad(tableName: string) {
        if (tableName === 'common' && this.gameComp) {
            this.initData();
            this.initialized = this.applyBossData(!this.initialized);
            return;
        }
        if ((tableName !== 'boss' && tableName !== 'bossLevel') || !this.gameComp) return;
        this.initData();
        this.initialized = this.applyBossData(!this.initialized);
        this.isInAttackRange = false;
        this.clearNavigationPath();
    }

    /** 更新攻击计时和行为状态。 */
    protected update(dt: number): void {
        if (EDITOR && !PREVIEW) return;
        if (gm.isGamePause || !this.initialized || this.hp <= 0) return;
        if (this.bossState === BossState.Chase && !this.isUsingSkill) {
            this.recoveryElapsed = 0;
            this.rageRegenElapsed += Math.max(0, dt);
            const seconds = Math.floor(this.rageRegenElapsed + 1e-9);
            if (seconds > 0) {
                this.rageRegenElapsed = Math.max(0, this.rageRegenElapsed - seconds);
                this.addRage(Math.max(0, Number(enemyCommonConfig.rageRegen) || 0) * seconds);
            }
        } else {
            this.rageRegenElapsed = 0;
        }
        this.updateAttackCooldown(dt);
        this.updateSkill(dt);
        // 攻击动画期间锁定行为，攻击间隔从动画结束后开始计时。
        if (this.isAttacking) return;
        const player = playerMgr.playerComp;
        const hasPlayer = player?.node?.isValid && player.node.activeInHierarchy && player.hp > 0;
        // 返回完成后恢复站岗。
        if (this.bossState === BossState.Return) {
            this.updateRecovery(dt);
            if (this.moveToward(this.patrolOrigin, dt)) {
                this.bossState = BossState.Patrol;
                this.playAnimation(BossAnimName.idle);
            }
            return;
        }
        // 仅站岗时检测追击范围。
        if (this.bossState === BossState.Patrol) {
            this.playAnimation(BossAnimName.idle);
            if (hasPlayer && this.chaseRange > 0
                && this.isInsideOriginRange(player.node.worldPosition, this.chaseRange)
                && this.isInsideOriginRange(player.node.worldPosition, this.validRange)) {
                this.bossState = BossState.Chase;
                this.recoveryElapsed = 0;
                this.clearNavigationPath();
            } else {
                this.updateRecovery(dt);
            }
            return;
        }
        // 有效范围始终以出生点为圆心。
        if (!hasPlayer || !this.isInsideOriginRange(player.node.worldPosition, this.validRange)) {
            this.bossState = BossState.Return;
            this.isInAttackRange = false;
            this.rageRegenElapsed = 0;
            this.stopSkill();
            this.clearNavigationPath();
            return;
        }
        const target = player.node.worldPosition;
        this.tryStartRageSkill();
        if (this.isUsingSkill) {
            this.isInAttackRange = false;
            this.chaseDuringSkill(target, dt);
            return;
        }
        this.chasePlayer(target, dt);
    }

    protected updateAttackCooldown(dt: number): void {
        if (!this.isAttacking) this.attackCooldown = Math.max(0, this.attackCooldown - dt);
    }

    protected chasePlayer(target: Vec3, dt: number): void {
        if (this.isAttacking) return;
        const dx = target.x - this.node.worldPosition.x;
        const dy = target.y - this.node.worldPosition.y;
        // 隔墙时继续寻路。
        const blocked = this.gameComp?.isWorldSegmentBlocked(this.node.worldPosition.x,
            this.node.worldPosition.y, target.x, target.y) ?? false;
        const stopDistance = this.attackDistance * (this.isInAttackRange ? 1 : 0.8);
        this.isInAttackRange = !blocked && dx * dx + dy * dy <= stopDistance * stopDistance;
        if (this.isInAttackRange) {
            this.clearNavigationPath();
            this.faceTarget(target);
            if (this.attackCooldown <= 0) this.normalAttack();
            else this.playAnimation(BossAnimName.idle);
        } else {
            this.moveToward(target, dt);
        }
    }

    /** 返回、站岗时每满 1 秒回血、减怒。 */
    protected updateRecovery(dt: number) {
        this.recoveryElapsed += Math.max(0, dt);
        const elapsed = Math.floor(this.recoveryElapsed + 1e-9);
        if (elapsed <= 0) return;
        this.recoveryElapsed = Math.max(0, this.recoveryElapsed - elapsed);
        const regen = Math.max(0, Number(enemyCommonConfig.hpRegenPercent) || 0);
        const decay = Math.max(0, Number(enemyCommonConfig.rageDecay) || 0);
        const hp = Math.min(this.maxHp, this.hp + this.maxHp * regen * elapsed);
        if (hp !== this.hp) {
            this.hp = hp;
            this.refreshHp();
        }
        const rage = Math.max(0, this.rage - decay * elapsed);
        if (rage !== this.rage) {
            this.rage = rage;
            this.refreshRage();
        }
    }

    /** 判断是否位于出生点指定半径内。 */
    protected isInsideOriginRange(point: Vec3, range: number) {
        const dx = point.x - this.patrolOrigin.x;
        const dy = point.y - this.patrolOrigin.y;
        return dx * dx + dy * dy <= range * range;
    }

    /** 是否处于攻击状态。 */
    get isAttacking() {
        return this.attackAnimationPlaying;
    }

    /** 累计自然增长与受伤怒气，不超过上限。 */
    addRage(amount: number) {
        if (this.hp <= 0 || this.isUsingSkill || !Number.isFinite(amount) || amount <= 0) return;
        this.rage = Math.min(this.maxRage, this.rage + amount);
        this.refreshRage();
        this.tryStartRageSkill();
    }

    /** 按当前下标调用子类技能，返回是否成功释放。 */
    protected startSkill(): boolean {        
        //TODO 只使用一个技能
        // this.currentSkillIndex = 1;
        const skill = (this as unknown as Record<string, unknown>)[`startSkill${this.currentSkillIndex}`];
        return typeof skill === 'function' && (skill as () => boolean).call(this);
    }

    /** Cast independently of attack cooldown, but never interrupt a normal attack. */
    private tryStartRageSkill(): boolean {
        if (gm.isGamePause || !this.initialized || this.hp <= 0
            || this.skillCount <= 0 || this.isAttacking || this.isUsingSkill
            || this.maxRage <= 0 || this.rage < this.maxRage) return false;
        const player = playerMgr.playerComp;
        if (this.bossState !== BossState.Chase || !player?.node?.isValid
            || !player.node.activeInHierarchy || player.hp <= 0
            || !this.isInsideOriginRange(player.node.worldPosition, this.validRange)) return false;
        const skillCount = Math.max(1, Math.floor(Number(this.skillCount) || 1));
        this.currentSkillIndex %= skillCount;
        if (!this.startSkill()) return false;
        this.currentSkillIndex = (this.currentSkillIndex + 1) % skillCount;
        this.rage = 0;
        this.rageRegenElapsed = 0;
        this.refreshRage();
        return true;
    }

    protected updateSkill(dt: number): void {}
    protected stopSkill(): void { audioMgr.stopSceneLoop(this.node); }
    get isUsingSkill(): boolean { return false; }

    /** 技能期间仍可追击，不进入普攻锁定。 */
    protected chaseDuringSkill(target: Vec3, dt: number) {
        this.moveToward(target, dt);
    }

    /** Circle/semicircle damage intersects the player's dedicated hitArea. */
    protected intersectsPlayerHitArea(radius: number, facingX = 0): boolean {
        const hitArea = playerMgr.playerComp?.hitArea;
        if (!hitArea) return false;
        const bounds = hitArea.getBoundingBoxToWorld();
        const origin = this.node.worldPosition;
        const minX = facingX > 0 ? Math.max(bounds.xMin, origin.x) : bounds.xMin;
        const maxX = facingX < 0 ? Math.min(bounds.xMax, origin.x) : bounds.xMax;
        if (minX > maxX) return false;
        const dx = Math.max(minX, Math.min(origin.x, maxX)) - origin.x;
        const dy = Math.max(bounds.yMin, Math.min(origin.y, bounds.yMax)) - origin.y;
        return dx * dx + dy * dy <= radius * radius;
    }

    /** 开始播放普通攻击，伤害由 damage 事件帧结算。 */
    protected normalAttack() {
        if (gm.isGamePause) return;
        if (this.isAttacking || this.isUsingSkill || this.attackCooldown > 0 || this.hp <= 0) return;
        this.attackAnimationPlaying = true;
        this.playAttackAnimation();
    }

    /** 每个 damage 事件按触发时的位置和朝向，独立结算一次伤害。 */
    private applyAttackDamage(): void {
        if (gm.isGamePause || !this.isValid || !this.enabledInHierarchy
            || !this.attackAnimationPlaying || this.hp <= 0) return;
        // 三个 Boss 在普攻 damage 帧分别复用 itemId 20、21、22 的武器攻击音效。
        const weaponId = [20, 21, 22][this.id];
        const effectName = weaponId === undefined ? undefined : weaponsConfig.getDataByItemId(weaponId)?.effectName;
        if (effectName) audioMgr.playSceneEffect(audioPath.weapon + effectName);
        const player = playerMgr.playerComp;
        if (!player?.node?.isValid || !player.node.activeInHierarchy || player.hp <= 0) return;
        if (this.intersectsPlayerHitArea(this.attackDistance, this.facingX)) {
            const dropItemId = bossConfig.getDataById(this.id)?.dropItemId;
            if (this.attackDamage > 0) this.gameComp?.playMeleeHit(player.hitArea, dropItemId);
            player.takeDamage(this.attackDamage, this);
        }
    }

    /** 播放一次攻击动画；动画结束后才解除攻击锁定并开始攻击间隔计时。 */
    private playAttackAnimation() {
        if (!this.roleAnim?.skeletonData || !this.roleAnim.findAnimation(BossAnimName.attack)) {
            this.finishAttackAnimation();
            return;
        }
        this.currentAnim = BossAnimName.attack;
        const entry = this.roleAnim.setAnimation(0, BossAnimName.attack, false);
        if (!entry) {
            this.finishAttackAnimation();
            return;
        }
        let attackSoundPlayed = false;
        this.roleAnim.setTrackEventListener(entry, (_entry, event) => {
            if (typeof event === 'number' || event.data.name !== 'damage') return;
            if (this.id === 3 && !attackSoundPlayed && !gm.isGamePause && this.isValid
                && this.enabledInHierarchy && this.attackAnimationPlaying && this.hp > 0
                && this.currentAnim === BossAnimName.attack) {
                attackSoundPlayed = true;
                audioMgr.playSceneEffect(audioPath.boss3Attack);
            }
            this.applyAttackDamage();
        });
        this.roleAnim.setTrackCompleteListener(entry, () => this.finishAttackAnimation());
    }

    private finishAttackAnimation() {
        if (!this.attackAnimationPlaying) return;
        this.attackAnimationPlaying = false;
        this.attackCooldown = Math.max(0.01, this.attackInterval);
        if (this.tryStartRageSkill()) return;
        this.playAnimation(BossAnimName.idle);
    }

    /** 翻转本体朝向。 */
    protected faceTarget(target: Vec3) {
        const dx = target.x - this.node.worldPosition.x;
        if (Math.abs(dx) < 0.001) return;
        this.facingX = dx > 0 ? 1 : -1;
        if (!this.roleAnim) return;
        const scale = this.roleAnim.node.scale;
        this.roleAnim.node.setScale(-this.facingX * Math.abs(scale.x), scale.y, scale.z);
    }

    /** 播放动画，force 表示强制重播。 */
    protected playAnimation(name: string, loop = true, force = false) {
        if (!this.roleAnim?.skeletonData || !this.roleAnim.findAnimation(name)) return;
        if (!force && this.currentAnim === name) return;
        this.currentAnim = name;
        return this.roleAnim.setAnimation(0, name, loop);
    }

    /** 清空路线，允许立即重新寻路。 */
    protected clearNavigationPath() {
        this.navigationPath.length = 0;
        this.navigationIndex = 0;
        this.navigationTarget.set(Number.NaN, Number.NaN, 0);
        this.navigationReplanRemaining = 0;
    }

    /** 沿路线移动并处理静态碰撞。 */
    protected moveToward(target: Vec3, dt: number, animation = BossAnimName.move, speed = this.moveSpeed) {
        if (this.isAttacking) return false;
        const current = this.node.worldPosition;
        if (Math.hypot(target.x - current.x, target.y - current.y) < 0.5) {
            this.clearNavigationPath();
            return true;
        }
        this.navigationReplanRemaining = Math.max(0, this.navigationReplanRemaining - dt);
        // 目标偏移超过 24 时，按 0.35 秒间隔重规划。
        const targetMoved = Math.hypot(target.x - this.navigationTarget.x, target.y - this.navigationTarget.y) > 24;
        const pathFinished = this.navigationPath.length > 0
            && this.navigationIndex >= this.navigationPath.length;
        // 已走完路线立即更新；寻路失败仍按间隔重试。
        if (pathFinished || this.navigationReplanRemaining <= 0
            && (this.navigationIndex >= this.navigationPath.length || targetMoved)) {
            this.navigationTarget.set(target);
            this.navigationReplanRemaining = 0.35 + Math.random() * 0.1;
            const retargeted = this.moveCollider && this.gameComp
                && this.collisionMover.retargetPath(this.node, this.moveCollider, this.gameComp,
                    target, this.navigationPath, this.navigationIndex);
            if (!retargeted) {
                this.navigationPath.length = 0;
                this.navigationIndex = 0;
                if (this.moveCollider && this.gameComp) {
                    this.collisionMover.findPath(this.node, this.moveCollider, this.gameComp, target, this.navigationPath);
                } else {
                    this.navigationPath.push(new Vec3(target.x, target.y, current.z));
                }
            }
        }
        let waypoint = this.navigationPath[this.navigationIndex];
        if (!waypoint) {
            this.playAnimation(BossAnimName.idle);
            return false;
        }
        let distance = Math.hypot(waypoint.x - current.x, waypoint.y - current.y);
        // 仅跳过已到达路点，避免穿过转角。
        while (distance < 0.5 && this.navigationIndex + 1 < this.navigationPath.length) {
            waypoint = this.navigationPath[++this.navigationIndex];
            distance = Math.hypot(waypoint.x - current.x, waypoint.y - current.y);
        }
        const step = Math.min(distance, speed * Math.max(0, dt));
        if (distance < 0.001) {
            this.clearNavigationPath();
            return false;
        }
        if (step <= 0) return false;
        const dx = (waypoint.x - current.x) / distance * step;
        const dy = (waypoint.y - current.y) / distance * step;
        this.faceTarget(waypoint);
        this.playAnimation(animation);
        if (this.moveCollider && this.gameComp) {
            this.collisionMover.moveWorld(this.node, this.moveCollider, this.gameComp, dx, dy, this.actualMove);
            // 向前进度不足 20% 时重新寻路。
            if ((this.actualMove.x * dx + this.actualMove.y * dy) / step < step * 0.2) {
                this.clearNavigationPath();
            }
        } else {
            this.node.setWorldPosition(current.x + dx, current.y + dy, current.z);
        }
        if (Math.hypot(waypoint.x - this.node.worldPosition.x, waypoint.y - this.node.worldPosition.y) < 0.5) {
            this.navigationIndex++;
        }
        return Math.hypot(target.x - this.node.worldPosition.x, target.y - this.node.worldPosition.y) < 0.5;
    }

    /** 当前血量比例。 */
    get hpPercent() { return this.hp / this.maxHp; }

    /** 受伤处理，返回是否成功受伤。 */
    takeDamage(damage: number, source?: unknown, _isReflected = false) {
        if (gmConfig.isBossInvincible || !Number.isFinite(damage) || damage <= 0 || this.hp <= 0) return false;
        const actualDamage = Math.min(this.hp, damage);
        this.hp -= actualDamage;
        this.addRage(actualDamage);
        this.refreshHp();
        this.gameComp?.showDamageFloat(this.node, actualDamage);
        if (this.hp <= 0) {
            this.gameComp?.recordRankDefeat('boss', source);
            this.gameComp?.onBossDefeated(this);
            this.gameComp?.spawnDeathBox('boss', this.node.worldPosition);
            this.grantDefeatRewards();
            this.playDeath();
        }
        return true;
    }

    /**击败后立即结算奖励，先显示击杀与金币提示，再显示可能获得的武器。 */
    private grantDefeatRewards() {
        const data = bossConfig.getDataById(this.id);
        const levelData = this.bossLevelData;
        if (!data || !levelData) return;
        const gold = pData.grantBossDropGold(this.id, Number(data.dropGoldLimit), Number(levelData.dropGoldNum));
        const messages = [`<color=#FFFFFF>成功击杀<color=#00D6FF>${data.name}</color>，获得<color=#FFEB00>金币*${gold}</color></color>`];

        const probability = Math.max(0, Math.min(100, Number(levelData.dropItemProb) || 0));
        if (probability > 0 && Math.random() * 100 < probability) {
            const itemId = Number(data.dropItemId);
            const itemData = getItemDataByItemId(itemId);
            if (itemData) {
                pData.fixStorehouseData(itemId, 1);
                messages.push(`获得<color=#FFEB00>${itemData.name}</color>(已放入仓库)`);
            }
        }
        uiMgr.showRewardTips2(messages);
    }

    /** 播放死亡动画后隐藏。 */
    protected playDeath() {
        const deathSound = [audioPath.boss0Death, audioPath.boss1Death, audioPath.boss2Death, audioPath.boss3Death][this.id];
        if (deathSound) audioMgr.playSceneEffect(deathSound);
        this.bossState = BossState.Patrol;
        if (pData.getBossBookState(this.id) !== BossBookState.Defeated) {
            pData.setBossBookState(this.id, BossBookState.Defeated);
        }
        this.stopSkill();
        this.attackAnimationPlaying = false;
        this.clearNavigationPath();
        if (this.hpNode) this.hpNode.active = false;
        if (this.angerNode) this.angerNode.active = false;
        if (this.roleNameLab) this.roleNameLab.node.active = false;
        const finish = () => { if (this.isValid && this.hp <= 0) this.node.active = false; };
        if (!this.roleAnim?.skeletonData || !this.roleAnim.findAnimation(BossAnimName.die)) { finish(); return; }
        const entry = this.roleAnim.setAnimation(0, BossAnimName.die, false);
        this.roleAnim.setTrackCompleteListener(entry, finish);
    }

    /** 怒气减少时虚影追赶，immediate 表示立即同步。 */
    refreshRage(immediate = false) {
        const percent = this.maxRage > 0
            ? Math.max(0, Math.min(1, this.rage / this.maxRage)) : 0;
        const reduced = this.angerBar && percent < this.angerBar.fillRange;
        if (this.angerBar) this.angerBar.fillRange = percent;
        if (!this.angerBase) return;
        // 自然增长不打断尚未追上的虚影。
        if (!immediate && !reduced && this.angerBase.fillRange > percent) return;
        Tween.stopAllByTarget(this.angerBase);
        if (immediate || !reduced) this.angerBase.fillRange = percent;
        else tween(this.angerBase)
            .to(0.3, { fillRange: percent }, { easing: 'linear' })
            .call(() => this.refreshRage(true))
            .start();
    }

    /** 刷新血条，immediate 表示立即同步虚影。 */
    refreshHp(immediate = false) {
        gm.Event?.emit(GameEvent.bossHpChanged, this, immediate);
        const percent = Math.max(0, Math.min(1, this.hpPercent));
        const reduced = this.hpBar && percent < this.hpBar.fillRange;
        if (this.hpBar) this.hpBar.fillRange = percent;
        if (!this.baseHp) return;

        if (!immediate && reduced) {
            this.scheduleOnce(this.animateHpLoss);
            return;
        }
        this.unschedule(this.animateHpLoss);
        Tween.stopAllByTarget(this.baseHp);
        this.baseHp.fillRange = percent;
    }

    /** 同一帧多段伤害共用一次虚影补间，实际血条仍立即更新。 */
    private animateHpLoss() {
        if (!this.baseHp?.isValid || !this.hpBar?.isValid) {
            return;
        }
        Tween.stopAllByTarget(this.baseHp);
        tween(this.baseHp).to(0.2, { fillRange: this.hpBar.fillRange }, { easing: 'linear' }).start();
    }
}
