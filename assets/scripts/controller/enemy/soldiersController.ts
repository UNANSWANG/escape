import { audioMgr } from '../../manager/audioManager';
import { _decorator, Animation, Color, Component, Label, Node, sp, Sprite, tween, Tween, UITransform, UIOpacity, Vec2, Vec3 } from 'cc';
import { ccTools } from '../../extention/generalTools';
import { UIGame } from '../../UIPage/UIGame';
import { audioPath, imgPath, spinePath, UIPath } from '../../manager/pathConfig';
import { ScoutType, soldiersData } from '../../data/soldiersData';
import { configData, enemyCommonConfig, GameEvent, playerCommonConfig, soldierCommonConfig } from '../../manager/configData';
import { armsConfig } from '../../json/jsonArms';
import { weaponsConfig } from '../../json/jsonWeapons';
import { gm } from '../../manager/gm';
import { playerMgr } from '../../manager/playerManager';
import { smokeMgr } from '../../manager/smokeManager';
import { weaponsController } from '../weaponsController';
import { gunController } from '../gunController';
import { knifeController } from '../knifeController';
import { shotgunController } from '../shotgunController';
import { grenadeController } from '../grenadeController';
import { sniperController } from '../sniperController';
import { StaticCollisionMover } from '../staticCollisionMover';
const { ccclass, property } = _decorator;

enum enemyAnim {
    /**静止 */
    idle = "idle",
    /**移动 */
    move = "move",
    /**死亡 */
    die = "die",
}

/**巡逻阶段。 */
enum PatrolState {
    /**待机，没有正在执行的巡逻移动。 */
    Idle,
    /**正在前往巡逻目标点。 */
    Moving,
    /**已到达巡逻目标点，等待下一次巡逻。 */
    Waiting,
}

/**士兵行为状态。 */
enum SoldierState {
    /**按照巡逻配置活动。 */
    Patrol,
    /**已发现玩家，正在追击或攻击。 */
    Chase,
    /**追击结束，正在返回巡逻区域。 */
    Return,
}

@ccclass('soldiersController')
export class soldiersController extends Component {
    /**小兵当前游戏内id */
    id: number = 0;
    /**兵种id */
    armsId: number = 0;
    /**游戏脚本 */
    gameComp: UIGame = null;
    /**最大血量 */
    maxHp: number = 100;
    /**当前血量 */
    hp: number = 0;
    /**攻击伤害 */
    attackDamage: number = 0;
    /**兵种表配置的基础移动速度。 */
    private moveSpeed = configData.moveSpeed;

    ///
    ///节点
    ///
    /**角色spine节点 */
    roleAnim: sp.Skeleton = null;
    /** Dedicated damage bounds, cached from hitArea. */
    hitArea: UITransform = null;
    /**手持武器节点 */
    weaponNode: Node = null;
    private nameLab: Label = null;
    /**血量节点 */
    hpNode: Node = null;
    /**血量图片 */
    hpBar: Sprite = null;
    /**血量虚影 */
    baseHp: Sprite = null;
    /**特效动画节点 */
    effectNode: Node = null;
    /**血量虚影追赶动画时长 */
    private hpShadowDuration: number = 0.3;
    private patrolState: PatrolState = PatrolState.Idle;
    private soldierState: SoldierState = SoldierState.Patrol;
    private scoutType: ScoutType = ScoutType.StandGuard;
    private patrolOrigin = new Vec3();
    private patrolTarget = new Vec3();
    private areaCandidate = new Vec3();
    private returnTarget = new Vec3();
    private areaCandidatePath: Vec3[] = [];
    private patrolPosition = new Vec3();
    private patrolPath: Vec3[] = [];
    private pathIndex = 0;
    private pathDirection = 1;
    private rangeRadius = 0;
    private isPathLoop = false;
    private waitRemaining = 0;
    private currentAnim: enemyAnim = null;
    private weaponDefaultX = 0;
    private weaponComp: weaponsController = null;
    private attackCooldown = 0;
    private isAttacking = false;
    private gunResetRemaining: number | null = null;
    private detectRange = 0;
    private chaseTimeRange: [number, number] = [0, 0];
    private chaseRemaining = 0;
    /** NPC 脚底碰撞区域及静态障碍物移动器。 */
    private moveCollider: UITransform = null;
    private collisionMover = new StaticCollisionMover();
    private actualMove = new Vec3();
    /** 根据当前移动动画切换烟雾，持续播放时不重复启动。 */
    private moveSmokeNode: Node = null;
    private moveSmokeAnim: Animation = null;
    private isMoveSmokePlaying = false;
    /** A* 计算得到的世界坐标路线。玩家移动时会定期重新规划。 */
    private navigationPath: Vec3[] = [];
    private navigationIndex = 0;
    private navigationTarget = new Vec3(Number.NaN, Number.NaN, 0);
    private navigationReplanRemaining = 0;
    private readonly navigationReplanInterval = 0.35;

    protected onLoad(): void {
        this.roleAnim = this.node.getChildByName("roleAnim").getComponent(sp.Skeleton);
        this.hitArea = this.node.getChildByName('hitArea')?.getComponent(UITransform);
        this.moveSmokeNode = this.node.getChildByPath('roleAnim/moveSmoke');
        this.moveSmokeAnim = this.moveSmokeNode?.getComponent(Animation);
        this.setMoveSmokeVisible(false);
        this.weaponNode = this.node.getChildByName("weapons");
        this.nameLab = this.node.getChildByName('nameLab')?.getComponent(Label);
        this.weaponDefaultX = this.weaponNode?.position.x ?? 0;
        this.hpNode = this.node.getChildByName("hpNode");
        this.hpBar = this.hpNode.getChildByName("bar").getComponent(Sprite);
        this.baseHp = this.hpNode.getChildByName("base").getComponent(Sprite);
        this.effectNode = this.node.getChildByName("effectNode");
        this.moveCollider = this.node.getChildByName('colliderBox')?.getComponent(UITransform);
        if (!this.moveCollider) console.warn('NPC 预制体缺少 colliderBox 或 UITransform，无法避开地图碰撞体');
        gm.Event.on(GameEvent.loadTable, this.onTableLoad, this);
    }

    protected onDestroy(): void {
        Tween.stopAllByTarget(this.baseHp);
        gm.Event.off(GameEvent.loadTable, this.onTableLoad, this);
    }

    /** 以士兵实际播放的移动动画为准。 */
    protected lateUpdate(dt: number): void {
        const animation = this.roleAnim?.skeletonData ? this.roleAnim.getCurrent(0)?.animation?.name : '';
        this.setMoveSmokeVisible(animation === enemyAnim.move && !gm.isGamePause && this.hp > 0);
    }

    protected onDisable(): void {
        this.setMoveSmokeVisible(false);
    }

    private setMoveSmokeVisible(visible: boolean): void {
        if (!this.moveSmokeNode?.isValid) return;
        if (this.isMoveSmokePlaying === visible && this.moveSmokeNode.active === visible) return;
        this.isMoveSmokePlaying = visible;
        if (visible) {
            this.moveSmokeNode.active = true;
            this.moveSmokeAnim?.play();
        } else {
            this.moveSmokeAnim?.stop();
            this.moveSmokeNode.active = false;
        }
    }

    /**初始化 */
    init(comp: UIGame, id: number, armsId: number, data: soldiersData = null) {
        this.gameComp = comp;
        this.id = id;
        this.armsId = armsId;
        this.initArmsData();
        this.initWeapon();

        this.refreshRoleSpine();

        this.initPatrol(data);
    }

    protected update(dt: number): void {
        if (gm.isGamePause || this.hp <= 0) return;
        // 在处理已有追击前同步新烟雾的首次进入清除。
        const playerHidden = smokeMgr.isPlayerHidden;
        this.attackCooldown = Math.max(0, this.attackCooldown - dt);
        this.updateGunReset(dt);
        if (this.soldierState === SoldierState.Chase) {
            this.updateChase(dt);
            return;
        }
        if (this.soldierState === SoldierState.Return) {
            this.updateReturn(dt);
            return;
        }
        if (!playerHidden && this.canDetectPlayer()) {
            this.startChase();
            return;
        }
        if (this.patrolState === PatrolState.Moving) {
            this.updatePatrolMovement(dt);
        } else if (this.patrolState === PatrolState.Waiting) {
            this.waitRemaining -= dt;
            if (this.waitRemaining <= 0) this.startNextPatrolLeg();
        }
    }

    /** 兵种的生命值、移速和追击参数与武器装配分开初始化。 */
    private initArmsData() {
        const arms = armsConfig.getDataById(this.armsId);
        if (this.nameLab) {
            this.nameLab.string = arms?.name ?? '';
            this.nameLab.node.active = true;
        }
        const speed = Number(arms?.speed);
        this.moveSpeed = Number.isFinite(speed) ? Math.max(0, speed) : configData.moveSpeed;
        if (!arms) return;
        this.maxHp = Math.max(1, arms.hp);
        this.hp = this.maxHp;
        this.refreshHp(true);
        this.detectRange = Math.max(0, arms.detectRange);
        try {
            const range = JSON.parse(arms.chaseTime);
            if (!Array.isArray(range) || range.length !== 2) throw new Error('chaseTime must be [min, max]');
            const first = Number(range[0]);
            const second = Number(range[1]);
            if (!Number.isFinite(first) || !Number.isFinite(second)) throw new Error('invalid chaseTime bounds');
            this.chaseTimeRange = [Math.max(0, Math.min(first, second)), Math.max(0, first, second)];
        } catch (error) {
            console.warn(`兵种 ${this.armsId} 的 chaseTime 配置无效: ${arms.chaseTime}`);
        }
    }

    /** 一名小兵只装配兵种表指定的一把武器。 */
    private initWeapon() {
        const arms = armsConfig.getDataById(this.armsId);
        if (!arms) return;
        const weaponData = weaponsConfig.getDataByItemId(arms.weaponId);
        if (!weaponData || !this.weaponNode) return;
        const oldWeapon = this.weaponNode.getComponent(weaponsController);
        if (oldWeapon) this.weaponNode.removeComponent(oldWeapon);
        if (weaponData.type === 0) this.weaponComp = this.weaponNode.addComponent(knifeController);
        else if (weaponData.type === 4) this.weaponComp = this.weaponNode.addComponent(shotgunController);
        else if (weaponData.type === 5) this.weaponComp = this.weaponNode.addComponent(sniperController);
        else if (weaponData.type === 7) this.weaponComp = this.weaponNode.addComponent(grenadeController);
        else this.weaponComp = this.weaponNode.addComponent(gunController);

        this.weaponComp.applyStats(weaponData);
        this.weaponComp.initWeaponSpine(weaponData.itemId);
        this.weaponComp.attack *= soldierCommonConfig.npcAttackPercent;
        const attackRangePercent = Number.isFinite(soldierCommonConfig.npcAttackRangePercent)
            ? Math.max(0, soldierCommonConfig.npcAttackRangePercent) : 1;
        this.weaponComp.attackRange *= attackRangePercent;
        const fireRatePercent = Number.isFinite(soldierCommonConfig.npcFireRatePercent)
            && soldierCommonConfig.npcFireRatePercent > 0
            ? soldierCommonConfig.npcFireRatePercent : 1;
        // 射速与攻击间隔成反比：80% 射速对应基础攻击间隔除以 0.8。
        this.weaponComp.attackInterval /= fireRatePercent;
        this.weaponComp.targetPlayer = true;
        this.weaponComp.damageSource = this;
        this.weaponComp.bindToRole(this.roleAnim);
        this.weaponComp.resetRotation(true);
        this.weaponComp.playIdleAnim();
        this.attackCooldown = 0;
        this.gunResetRemaining = null;
    }

    private onTableLoad(tableName: string) {
        if (tableName === 'arms') this.initArmsData();
        if (tableName === 'arms' || tableName === 'weapons') this.initWeapon();
    }

    private canDetectPlayer() {
        const player = playerMgr.playerComp;
        if (!player?.node?.isValid || !player.node.activeInHierarchy || player.hp <= 0 || this.detectRange <= 0) return false;
        const dx = player.node.worldPosition.x - this.node.worldPosition.x;
        const dy = player.node.worldPosition.y - this.node.worldPosition.y;
        return dx * dx + dy * dy <= this.detectRange * this.detectRange;
    }

    private startChase() {
        this.soldierState = SoldierState.Chase;
        this.clearNavigationPath();
        if (this.scoutType === ScoutType.AreaScout && this.rangeRadius > 0) {
            if (!this.pickReachableAreaPoint(this.returnTarget)) this.returnTarget.set(this.patrolOrigin);
        } else if (this.scoutType === ScoutType.PathScout && this.patrolPath.length > 0) {
            // pathIndex 始终指向巡逻的下一个路径点。
            this.returnTarget.set(this.patrolPath[this.pathIndex]);
        } else {
            this.returnTarget.set(this.patrolOrigin);
        }
        this.gameComp?.clampWorldPointToMap(this.node, this.returnTarget, this.returnTarget);
        const [min, max] = this.chaseTimeRange;
        this.chaseRemaining = min + Math.random() * (max - min);
    }

    private updateChase(dt: number) {
        this.chaseRemaining -= dt;
        const player = playerMgr.playerComp;
        if (this.chaseRemaining <= 0 || !player?.node?.isValid || !player.node.activeInHierarchy || player.hp <= 0) {
            this.finishChase();
            return;
        }
        if (this.updateAttack(dt)) return;
        this.moveToward(player.node.worldPosition, dt);
    }

    private finishChase() {
        this.stopAttack();
        this.clearNavigationPath();
        this.soldierState = SoldierState.Return;
        this.playPatrolAnimation(enemyAnim.move);
    }

    /** 清除追击后立即恢复正常巡逻，不强制完成巡逻路段。 */
    clearPlayerLock(): void {
        if (this.soldierState !== SoldierState.Chase) return;
        this.stopAttack();
        this.clearNavigationPath();
        this.chaseRemaining = 0;
        this.soldierState = SoldierState.Patrol;
        this.startNextPatrolLeg();
        this.weaponNode?.getComponent(sniperController)?.cancelCharge();
        this.weaponComp?.clearAimTarget();
    }

    private updateReturn(dt: number) {
        if (!this.moveToward(this.returnTarget, dt)) return;
        this.soldierState = SoldierState.Patrol;
        if (this.scoutType === ScoutType.StandGuard || this.scoutType === ScoutType.AreaScout && this.rangeRadius <= 0) {
            this.patrolState = PatrolState.Idle;
            this.playPatrolAnimation(enemyAnim.idle);
        } else {
            this.arriveAtPatrolTarget();
        }
    }

    /** 只有追击状态才会调用攻击；武器射程外继续向玩家移动。 */
    private updateAttack(dt: number) {
        const player = playerMgr.playerComp;
        const weapon = this.weaponComp;
        if (!weapon || !player?.node?.isValid || !player.node.activeInHierarchy || player.hp <= 0) {
            this.stopAttack();
            return false;
        }
        const dx = player.node.worldPosition.x - this.node.worldPosition.x;
        const dy = player.node.worldPosition.y - this.node.worldPosition.y;
        // 进入攻击需要比最大射程更近一些，离开时仍按最大射程判断，避免边缘反复切换。
        const enterRange = Math.max(0, weapon.attackRange - Math.min(20, weapon.attackRange * 0.1));
        const allowedRange = this.isAttacking ? weapon.attackRange : enterRange;
        // 隔着墙即使在武器射程内也继续寻路，避免 NPC 停在障碍物另一侧攻击。
        const sightBlocked = this.gameComp?.isWorldSegmentBlocked(
            this.node.worldPosition.x, this.node.worldPosition.y,
            player.node.worldPosition.x, player.node.worldPosition.y) ?? false;
        if (dx * dx + dy * dy > allowedRange * allowedRange || sightBlocked) {
            this.stopAttack();
            return false;
        }
        if (!this.isAttacking) {
            this.gunResetRemaining = null;
            weapon.stopResetRotationTween();
        }
        this.isAttacking = true;
        this.playPatrolAnimation(enemyAnim.idle);
        weapon.aimAt(player.node);
        if (this.attackCooldown > 0) return true;

        const knife = weapon instanceof knifeController ? weapon : null;
        const attacked = knife ? knife.attackInFacingDirection()
            : (weapon as gunController).fireBullet(this.gameComp?.gameUINode, dt);
        if (attacked && !knife) {
            this.attackCooldown = weapon.attackInterval;
        }
        return true;
    }

    private stopAttack() {
        if (!this.isAttacking) return;
        this.isAttacking = false;
        this.weaponNode?.getComponent(sniperController)?.cancelCharge();
        this.weaponComp?.clearAimTarget();
        this.gunResetRemaining = Math.max(0, playerCommonConfig.gunResetTime);
        if (this.patrolState === PatrolState.Moving) this.playPatrolAnimation(enemyAnim.move);
    }

    private updateGunReset(dt: number) {
        if (this.gunResetRemaining === null || this.isAttacking) return;
        this.gunResetRemaining = Math.max(0, this.gunResetRemaining - dt);
        if (this.gunResetRemaining > 0) return;
        this.gunResetRemaining = null;
        this.weaponComp?.resetRotation();
    }

    private initPatrol(data: soldiersData) {
        this.scoutType = data?.scoutType ?? ScoutType.StandGuard;
        this.rangeRadius = Math.max(0, data?.rangeRadius ?? 0);
        this.isPathLoop = data?.isLoop ?? false;
        this.patrolOrigin.set(this.node.worldPosition);
        this.patrolPath = (data?.scoutPath ?? [])
            .filter(point => point?.isValid)
            .map(point => new Vec3(point.worldPosition.x, point.worldPosition.y, this.patrolOrigin.z));
        this.pathIndex = 0;
        this.pathDirection = 1;
        this.waitRemaining = 0;
        this.soldierState = SoldierState.Patrol;
        this.patrolState = PatrolState.Idle;
        this.playPatrolAnimation(enemyAnim.idle);
        this.setWeaponDefaultAngle();
        this.startNextPatrolLeg();
    }

    private startNextPatrolLeg() {
        this.clearNavigationPath();
        if (this.scoutType === ScoutType.AreaScout && this.rangeRadius > 0) {
            if (!this.pickReachableAreaPoint(this.patrolTarget)) {
                this.patrolState = PatrolState.Idle;
                this.playPatrolAnimation(enemyAnim.idle);
                return;
            }
        } else if (this.scoutType === ScoutType.PathScout && this.patrolPath.length > 0) {
            this.patrolTarget.set(this.patrolPath[this.pathIndex]);
        } else {
            this.patrolState = PatrolState.Idle;
            this.playPatrolAnimation(enemyAnim.idle);
            return;
        }

        this.gameComp?.clampWorldPointToMap(this.node, this.patrolTarget, this.patrolTarget);
        this.facePatrolTarget(this.patrolTarget);
        this.patrolState = PatrolState.Moving;
        this.playPatrolAnimation(enemyAnim.move);
    }

    /** 均匀选取出生点周围圆形巡逻区中的目标点。 */
    private pickAreaPoint(out: Vec3) {
        const angle = Math.random() * Math.PI * 2;
        const radius = Math.sqrt(Math.random()) * this.rangeRadius;
        out.set(this.patrolOrigin.x + Math.cos(angle) * radius,
            this.patrolOrigin.y + Math.sin(angle) * radius, this.patrolOrigin.z);
    }

    /**在范围巡逻区域内随机生成点位，并通过寻路校验可达性。 */
    private pickReachableAreaPoint(out: Vec3) {
        for (let attempt = 0; attempt < 20; attempt++) {
            this.pickAreaPoint(this.areaCandidate);
            this.gameComp?.clampWorldPointToMap(this.node, this.areaCandidate, this.areaCandidate);
            if (!this.moveCollider || !this.gameComp) {
                out.set(this.areaCandidate);
                return true;
            }
            this.areaCandidatePath.length = 0;
            if (!this.collisionMover.findPath(this.node, this.moveCollider, this.gameComp,
                this.areaCandidate, this.areaCandidatePath)) continue;
            out.set(this.areaCandidate);
            return true;
        }
        return false;
    }

    /**按玩家的朝向规则翻转人物和枪，不影响名字和血条。 */
    private facePatrolTarget(target: Vec3) {
        const directionX = target.x - this.node.worldPosition.x;
        if (Math.abs(directionX) < 0.001) return;
        const facingScale = directionX > 0 ? -1 : 1;
        const animNode = this.roleAnim.node;
        const animScale = animNode.scale;
        animNode.setScale(facingScale * Math.abs(animScale.x), animScale.y, animScale.z);

        if (this.weaponComp) {
            this.weaponComp.setFacingByHorizontal(directionX);
        } else {
            const weapon = this.weaponNode;
            if (!weapon) return;
            const weaponScale = weapon.scale;
            weapon.setScale(facingScale * Math.abs(weaponScale.x), weaponScale.y, weaponScale.z);
            weapon.setPosition(facingScale < 0 ? -this.weaponDefaultX : this.weaponDefaultX,
                weapon.position.y, weapon.position.z);
            this.setWeaponDefaultAngle();
        }
    }

    /**与玩家武器回正时使用相同的左右默认角度。 */
    private setWeaponDefaultAngle() {
        if (this.weaponNode) this.weaponNode.angle = this.weaponNode.scale.x < 0 ? 10 : -10;
    }

    private updatePatrolMovement(dt: number) {
        if (this.moveToward(this.patrolTarget, dt)) this.arriveAtPatrolTarget();
    }

    /** 按 A* 路线逐个前往路点；碰撞移动器只作为路线执行时的安全保护。 */
    private moveToward(target: Vec3, dt: number) {
        const current = this.node.worldPosition;
        const targetDx = target.x - current.x;
        const targetDy = target.y - current.y;
        const targetDistance = Math.hypot(targetDx, targetDy);
        const step = Math.max(0, this.moveSpeed * dt);
        if (targetDistance < 0.5) {
            this.clearNavigationPath();
            return true;
        }

        this.navigationReplanRemaining = Math.max(0, this.navigationReplanRemaining - dt);
        const targetMovedX = target.x - this.navigationTarget.x;
        const targetMovedY = target.y - this.navigationTarget.y;
        const targetMoved = targetMovedX * targetMovedX + targetMovedY * targetMovedY > 24 * 24;
        if (this.navigationIndex >= this.navigationPath.length && this.navigationReplanRemaining <= 0
            || targetMoved && this.navigationReplanRemaining <= 0) {
            this.rebuildNavigationPath(target);
        }
        let waypoint = this.navigationPath[this.navigationIndex];
        if (!waypoint) {
            this.playPatrolAnimation(enemyAnim.idle);
            return false;
        }

        let dx = waypoint.x - current.x;
        let dy = waypoint.y - current.y;
        let distance = Math.hypot(dx, dy);
        // 只跳过已经实际抵达的路点，不能因为单帧步长较大而跨过障碍物转角。
        while (distance < 0.5 && this.navigationIndex + 1 < this.navigationPath.length) {
            this.navigationIndex++;
            waypoint = this.navigationPath[this.navigationIndex];
            dx = waypoint.x - current.x;
            dy = waypoint.y - current.y;
            distance = Math.hypot(dx, dy);
        }

        if (distance < 0.001 || step <= 0) return false;
        this.facePatrolTarget(this.navigationPath[this.navigationIndex]);
        this.playPatrolAnimation(enemyAnim.move);
        const moveDistance = Math.min(distance, step);
        const directionX = dx / distance;
        const directionY = dy / distance;

        if (!this.moveCollider || !this.gameComp) {
            this.patrolPosition.set(current.x + directionX * moveDistance,
                current.y + directionY * moveDistance, current.z);
            this.node.setWorldPosition(this.patrolPosition);
        } else {
            this.collisionMover.moveWorld(this.node, this.moveCollider, this.gameComp,
                directionX * moveDistance, directionY * moveDistance, this.actualMove);
            const forwardProgress = this.actualMove.x * directionX + this.actualMove.y * directionY;
            if (forwardProgress < moveDistance * 0.2) {
                // 受阻后等待重规划间隔，避免连续顶墙时每帧运行整图寻路。
                this.navigationPath.length = 0;
                this.navigationIndex = 0;
                this.navigationReplanRemaining = this.navigationReplanInterval + Math.random() * 0.1;
            }
        }

        const remainingX = target.x - this.node.worldPosition.x;
        const remainingY = target.y - this.node.worldPosition.y;
        const arrived = remainingX * remainingX + remainingY * remainingY < 0.25;
        if (arrived) {
            this.clearNavigationPath();
        } else {
            const waypointRemainingX = waypoint.x - this.node.worldPosition.x;
            const waypointRemainingY = waypoint.y - this.node.worldPosition.y;
            if (waypointRemainingX * waypointRemainingX + waypointRemainingY * waypointRemainingY < 0.25) {
                this.navigationIndex++;
            }
        }
        return arrived;
    }

    private rebuildNavigationPath(target: Vec3) {
        this.navigationReplanRemaining = this.navigationReplanInterval + Math.random() * 0.1;
        if (this.moveCollider && this.gameComp
            && this.collisionMover.retargetPath(this.node, this.moveCollider, this.gameComp,
                target, this.navigationPath, this.navigationIndex)) {
            this.navigationTarget.set(target);
            return;
        }
        this.navigationPath.length = 0;
        this.navigationIndex = 0;
        this.navigationTarget.set(target);
        if (!this.moveCollider || !this.gameComp) {
            this.navigationPath.push(new Vec3(target.x, target.y, this.node.worldPosition.z));
            return;
        }
        this.collisionMover.findPath(this.node, this.moveCollider, this.gameComp,
            target, this.navigationPath);
    }

    private clearNavigationPath() {
        this.navigationPath.length = 0;
        this.navigationIndex = 0;
        this.navigationTarget.set(Number.NaN, Number.NaN, 0);
        this.navigationReplanRemaining = 0;
    }

    private arriveAtPatrolTarget() {
        if (this.scoutType === ScoutType.PathScout) this.advancePathIndex();
        const [first, second] = soldierCommonConfig.patrolWaitTime;
        const min = Math.max(0, Math.min(first, second));
        const max = Math.max(min, first, second);
        this.waitRemaining = min + Math.random() * (max - min);
        this.patrolState = PatrolState.Waiting;
        this.playPatrolAnimation(enemyAnim.idle);
    }

    private advancePathIndex() {
        const count = this.patrolPath.length;
        if (count < 2) return;
        if (this.isPathLoop) {
            this.pathIndex = (this.pathIndex + 1) % count;
            return;
        }
        if (this.pathIndex === count - 1) this.pathDirection = -1;
        else if (this.pathIndex === 0) this.pathDirection = 1;
        this.pathIndex += this.pathDirection;
    }

    private playPatrolAnimation(animation: enemyAnim) {
        if (this.currentAnim === animation) return;
        this.currentAnim = animation;
        this.roleAnim.setAnimation(0, animation, true);
    }

    /**初始化时随机加载一套士兵 Spine，动画 id 范围为 0 到数量减 1。 */
    private async refreshRoleSpine() {
        const animId = Math.floor(Math.random() * configData.soldierAnimCount);
        const leftHandImg = this.weaponNode?.getChildByName('left')?.getChildByName('img')?.getComponent(Sprite);
        const rightHandImg = this.weaponNode?.getChildByName('right')?.getChildByName('img')?.getComponent(Sprite);
        const [loaded] = await Promise.all([
            ccTools.loadSpine(this.roleAnim, `${spinePath.soldier}${animId}`),
            ccTools.loadImg(leftHandImg, imgPath.soldierLeftHand + animId),
            ccTools.loadImg(rightHandImg, imgPath.soldierRightHand + animId),
        ]);
        if (!loaded || !this.isValid) return;

        // 更换骨骼数据后重新获取武器挂点，并恢复加载期间的当前动作。
        this.weaponComp?.bindToRole(this.roleAnim);
        if (this.hp <= 0) {
            this.playDeath();
            return;
        }
        const animation = this.currentAnim ?? enemyAnim.idle;
        this.currentAnim = null;
        this.playPatrolAnimation(animation);
    }

    /**生命值百分比 */
    get hpPercent() {
        return this.hp / this.maxHp;
    }

    /**受到伤害并刷新血条；死亡状态由 hp 为 0 表示。 */
    takeDamage(damage: number, source?: unknown, _isReflected = false) {
        if (!Number.isFinite(damage) || damage <= 0 || this.hp <= 0) return false;
        const playerHidden = smokeMgr.isPlayerHidden;
        const actualDamage = Math.min(this.hp, damage);
        this.hp -= actualDamage;
        this.refreshHp();
        // 敌方承受的伤害来自玩家；在烟雾中反击只唤起这个受击目标。
        if (this.hp > 0 && playerHidden) this.startChase();
        if (this.hp <= 0) {
            audioMgr.playSceneEffect(audioPath.death);
            this.gameComp?.recordRankDefeat('soldier', source);
            this.gameComp?.spawnDeathBox('soldier', this.node.worldPosition);
            this.stopAttack();
            this.patrolState = PatrolState.Idle;
            this.playDeath();
        }
        this.gameComp?.showDamageFloat(this.node, actualDamage);
        return true;
    }

    private playDeath() {
        this.setMoveSmokeVisible(false);
        if (this.weaponNode) this.weaponNode.active = false;
        if (this.hpNode) this.hpNode.active = false;
        if (this.nameLab) this.nameLab.node.active = false;
        if (this.effectNode) this.effectNode.active = false;
        const finish = () => {
            if (this.isValid && this.hp <= 0) this.node.active = false;
        };
        if (!this.roleAnim?.skeletonData || !this.roleAnim.findAnimation(enemyAnim.die)) {
            finish();
            return;
        }
        this.roleAnim.timeScale = 1;
        const entry = this.roleAnim.setAnimation(0, enemyAnim.die, false);
        this.roleAnim.setTrackCompleteListener(entry, finish);
    }

    /**刷新血量 */
    refreshHp(isImmediate: boolean = false) {
        let hpPercent = Math.max(0, Math.min(1, this.hpPercent));
        let isHpReduced = hpPercent < this.hpBar.fillRange;
        this.hpBar.fillRange = hpPercent;
        Tween.stopAllByTarget(this.baseHp);

        if (isImmediate || !isHpReduced) {
            this.baseHp.fillRange = hpPercent;
            return;
        }

        tween(this.baseHp)
            .to(this.hpShadowDuration, { fillRange: hpPercent }, { easing: "linear" })
            .start();
    }
}
