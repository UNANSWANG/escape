import { _decorator, Component, Mat4, Node, sp, Tween, tween, UITransform, Vec3 } from 'cc';
import { ccTools } from '../extention/generalTools';
import { audioPath, spinePath } from '../manager/pathConfig';
import { audioMgr } from '../manager/audioManager';
import type { EnemyTarget } from '../manager/enemyManager';
const { ccclass } = _decorator;

/** 所有手持武器共用的动画名称。 */
export enum weaponsAnimName { idle = 'idle', attack = 'attack' }

/** 从 weapons 表读取并应用到武器控制器的基础数值。 */
export interface WeaponStats {
    /** 武器类型，0 为近战武器。 */
    type?: number;
    /** 两次攻击之间的基础间隔（秒）。 */
    attackInterval: number;
    /** 子弹的基础飞行速度（世界坐标单位/秒）；近战武器不使用。 */
    flightSpeed: number;
    /** 单次命中的基础伤害。 */
    attack: number;
    /** 弹匣容量；-1 表示无限弹药，近战武器可配置为 1。 */
    capacity: number;
    /** 攻击射程（世界坐标单位），同时用于自动索敌和限制攻击距离。 */
    attackRange: number;
    /** 装备武器时的角色移动速度倍率。 */
    speed?: number;
    /** 单次攻击生成的子弹数；仅霰弹枪等多弹丸武器使用。 */
    bulletNum?: number;
    explodeRange?: number;
    spreadAngle?: number;
    /** 蓄力时间（秒）；仅狙击枪等蓄力武器使用。 */
    chargeTime?: number;
    /** 换弹时间（秒）；未配置时为 0。 */
    reloadTime?: number;
    /** 攻击音效文件名。 */
    effectName?: string;
}

/**
 * 手持武器基类。
 *
 * 负责角色挂点同步、朝向、瞄准、待机和回正等共通表现；子类只实现各自的攻击方式。
 */
@ccclass('weaponsController')
export class weaponsController extends Component {
    /** 武器所属敌方时，攻击目标为玩家。 */
    targetPlayer = false;
    /**武器所属角色，作为子弹和近战攻击的反伤目标。 */
    damageSource: EnemyTarget = null;
    /** 攻击间隔（秒），由 weapons 表 attackInterval 配置。 */
    attackInterval = 0.2;
    /** 子弹飞行速度；远程武器会逐发传给子弹控制器。 */
    flightSpeed = 2000;
    /** 攻击力。 */
    attack = 5;
    /** 弹匣容量；-1 表示无限弹药，近战武器可配置为 1。 */
    capacity = 20;
    get hasInfiniteAmmo(): boolean { return this.capacity === -1; }
    /** 换弹时间（秒），由 weapons 表 reloadTime 配置；未配置时为 0。 */
    reloadTime = 0;
    private effectName = '';

    protected playAttackEffect() {
        if (this.effectName) audioMgr.playSceneEffect(audioPath.weapon + this.effectName);
    }
    /** 攻击距离：用于自动索敌，并限制远程子弹的最大飞行距离。 */
    attackRange = 600;
    /** 装备该武器时的角色移动速度倍率。 */
    moveSpeedScale = 1;

    protected roleAnim: sp.Skeleton = null;
    protected weaponSkeleton: sp.Skeleton = null;
    protected weaponSocketBone: any = null;
    protected rightHandNode: Node = null;
    protected leftHandNode: Node = null;
    protected rightHandBone: any = null;
    protected leftHandBone: any = null;
    protected curWeaponAnimName = '';
    protected hasAimTarget = false;
    protected tempRoleWorldPos = new Vec3();
    protected tempSocketLocalPos = new Vec3();
    protected tempSocketWorldPos = new Vec3();
    protected tempSocketParentLocalPos = new Vec3();
    protected tempTargetParentLocalPos = new Vec3();
    protected tempTargetWorldPos = new Vec3();
    protected tempTargetWorldScale = new Vec3();
    protected tempHandBoneMatrix = new Mat4();
    private resetRotationTween: Tween<Node> = null;

    protected onLoad(): void {
        this.weaponSkeleton = this.getComponent(sp.Skeleton);
        this.rightHandNode = this.node.getChildByName('right');
        this.leftHandNode = this.node.getChildByName('left');
        if (this.rightHandNode) this.rightHandNode.active = true;
        if (this.leftHandNode) this.leftHandNode.active = true;
    }

    /** 应用 weapons 表中的基础数值；非法值保留当前默认值。 */
    applyStats(stats: WeaponStats) {
        this.effectName = stats.effectName || '';
        if (Number.isFinite(stats.type)) {
            const rightNode = this.node.getChildByName('right');
            if (rightNode) rightNode.active = stats.type !== 0;
        }
        if (Number.isFinite(stats.attackInterval)) this.attackInterval = Math.max(0, stats.attackInterval);
        if (Number.isFinite(stats.flightSpeed)) this.flightSpeed = Math.max(0, stats.flightSpeed);
        if (Number.isFinite(stats.attack)) this.attack = Math.max(0, stats.attack);
        if (Number.isFinite(stats.capacity)) {
            this.capacity = stats.capacity === -1 ? -1 : Math.max(0, Math.floor(stats.capacity));
        }
        if (Number.isFinite(stats.attackRange)) this.attackRange = Math.max(0, stats.attackRange);
        if (Number.isFinite(stats.speed)) this.moveSpeedScale = Math.max(0, stats.speed / 100);
        this.reloadTime = Number.isFinite(stats.reloadTime) ? Math.max(0, stats.reloadTime) : 0;
    }

    /** 根据物品 id 初始化武器外观，加载完成后重新获取骨骼并播放待机。 */
    async initWeaponSpine(itemId: number) {
        this.weaponSkeleton = this.getComponent(sp.Skeleton);
        if (!this.weaponSkeleton || !Number.isFinite(itemId)) return;
        this.weaponSkeleton.skeletonData = null;
        this.resetWeaponSpineBones();
        const loaded = await ccTools.loadSpine(this.weaponSkeleton, spinePath.weapon + itemId);
        if (!loaded || !this.isValid) return;
        this.resetWeaponSpineBones();
        this.playIdleAnim();
    }

    /** 更换骨骼数据后，旧骨骼对象不能继续用于挂点同步。 */
    protected resetWeaponSpineBones() {
        this.rightHandBone = null;
        this.leftHandBone = null;
        this.curWeaponAnimName = '';
    }

    /** 绑定到角色 Spine 的 weapons 挂点。 */
    bindToRole(roleAnim: sp.Skeleton) {
        this.roleAnim = roleAnim;
        this.weaponSocketBone = this.roleAnim?.findBone('weapons') ?? null;
        if (!this.weaponSocketBone) return false;
        this.syncToRoleSocket();
        return true;
    }

    protected lateUpdate(): void {
        this.syncToRoleSocket();
    }

    /** 同步武器节点到角色挂点，并保留武器自身的旋转和翻转。 */
    protected syncToRoleSocket() {
        if (!this.weaponSocketBone || !this.roleAnim?.node || !this.node.parent) return;
        this.roleAnim.node.updateWorldTransform();
        this.tempSocketLocalPos.set(this.weaponSocketBone.worldX, this.weaponSocketBone.worldY, 0);
        Vec3.transformMat4(this.tempSocketWorldPos, this.tempSocketLocalPos, this.roleAnim.node.worldMatrix);
        const parentTransform = this.node.parent.getComponent(UITransform);
        if (parentTransform) {
            parentTransform.convertToNodeSpaceAR(this.tempSocketWorldPos, this.tempSocketParentLocalPos);
            this.node.setPosition(this.tempSocketParentLocalPos);
        } else {
            this.node.setWorldPosition(this.tempSocketWorldPos);
        }
    }

    /** 根据水平移动或攻击方向翻转角色与当前武器。 */
    setFacingByHorizontal(directionX: number) {
        if (directionX === 0) return;
        const scaleX = directionX > 0 ? -1 : 1;
        const roleAnimNode = this.roleAnim?.node;
        if (roleAnimNode) {
            roleAnimNode.setScale(scaleX * Math.abs(roleAnimNode.scale.x), roleAnimNode.scale.y, roleAnimNode.scale.z);
        }
        const isWeaponFacingChanged = (this.node.scale.x < 0) !== (scaleX < 0);
        const isResettingRotation = !!this.resetRotationTween;
        this.node.setScale(scaleX * Math.abs(this.node.scale.x), this.node.scale.y, this.node.scale.z);
        if (isWeaponFacingChanged) {
            this.node.angle = -this.node.angle;
            if (isResettingRotation) this.resetRotation();
        }
    }

    /** 对准目标；子类可重写 updateAimRotation 适配枪口或近战攻击点。 */
    aimAt(target: Node) {
        if (!target?.isValid) return false;
        target.getWorldPosition(this.tempTargetWorldPos);
        const targetBody = target.getChildByName('roleAnim') || target;
        const targetHeight = targetBody.getComponent(UITransform)?.height || 0;
        targetBody.getWorldScale(this.tempTargetWorldScale);
        this.tempTargetWorldPos.y += targetHeight * Math.abs(this.tempTargetWorldScale.y) * 0.5;
        this.hasAimTarget = true;
        this.node.parent?.getWorldPosition(this.tempRoleWorldPos);
        const offsetX = this.tempTargetWorldPos.x - this.tempRoleWorldPos.x;
        this.setFacingByHorizontal(offsetX || 1);
        this.syncToRoleSocket();
        this.updateAimRotation();
        return true;
    }

    /**按世界方向瞄准；手动瞄准摇杆使用此入口。 */
    aimInDirection(direction: Vec3) {
        const length = Math.sqrt(direction.x * direction.x + direction.y * direction.y);
        if (length === 0) return false;

        this.node.parent?.getWorldPosition(this.tempRoleWorldPos);
        // 使用角色前方的虚拟目标点，沿用目标瞄准的枪口旋转和子弹方向计算。
        const aimDistance = 1000;
        this.tempTargetWorldPos.set(
            this.tempRoleWorldPos.x + direction.x / length * aimDistance,
            this.tempRoleWorldPos.y + direction.y / length * aimDistance,
            this.tempRoleWorldPos.z,
        );
        this.hasAimTarget = true;
        this.setFacingByHorizontal(direction.x || 1);
        this.syncToRoleSocket();
        this.updateAimRotation();
        return true;
    }

    /** 默认按武器节点中心对准，枪械子类会按枪口骨骼修正。 */
    protected updateAimRotation() {
        const parentTransform = this.node.parent?.getComponent(UITransform);
        if (!parentTransform) return;
        parentTransform.convertToNodeSpaceAR(this.tempTargetWorldPos, this.tempTargetParentLocalPos);
        const offsetX = this.tempTargetParentLocalPos.x - this.node.position.x;
        const offsetY = this.tempTargetParentLocalPos.y - this.node.position.y;
        const targetAngle = Math.atan2(offsetY, offsetX) * 180 / Math.PI;
        this.node.angle = Math.max(-90, Math.min(90, targetAngle));
    }

    clearAimTarget() { this.hasAimTarget = false; }

    resetRotation(isImmediate = false) {
        this.stopResetRotationTween();
        const resetAngle = this.getDefaultAngle();
        if (isImmediate) {
            this.node.angle = resetAngle;
            return;
        }
        this.resetRotationTween = tween(this.node)
            .to(0.1, { angle: resetAngle })
            .call(() => this.resetRotationTween = null)
            .start();
    }

    /** 默认待机角度；子类可按各自武器类型覆盖。 */
    protected getDefaultAngle(): number {
        return 0;
    }

    stopResetRotationTween() {
        this.resetRotationTween?.stop();
        this.resetRotationTween = null;
    }

    playIdleAnim() {
        if (!this.weaponSkeleton?.skeletonData || this.curWeaponAnimName === weaponsAnimName.idle) return;
        this.curWeaponAnimName = weaponsAnimName.idle;
        this.weaponSkeleton.setAnimation(0, weaponsAnimName.idle, true);
    }

    protected syncHandsToWeaponBones() {
        if (!this.rightHandBone || !this.leftHandBone) if (!this.bindHandsToWeaponBones()) return;
        this.syncNodeToBone2D(this.rightHandNode, this.rightHandBone);
        this.syncNodeToBone2D(this.leftHandNode, this.leftHandBone);
    }

    private bindHandsToWeaponBones() {
        if (!this.weaponSkeleton?.skeletonData || !this.rightHandNode || !this.leftHandNode) return false;
        this.weaponSkeleton.sockets = [];
        this.rightHandBone = this.weaponSkeleton.findBone('youshou');
        this.leftHandBone = this.weaponSkeleton.findBone('zuoshou');
        return !!this.rightHandBone && !!this.leftHandBone;
    }

    private syncNodeToBone2D(node: Node, bone: any) {
        if (!node || !bone) return;
        const matrix = this.tempHandBoneMatrix;
        Mat4.identity(matrix);
        matrix.m00 = bone.a; matrix.m01 = bone.c; matrix.m04 = bone.b; matrix.m05 = bone.d;
        matrix.m12 = bone.worldX; matrix.m13 = bone.worldY;
        node.matrix = matrix;
        node.setRotationFromEuler(0, 0, node.eulerAngles.z);
    }
}
