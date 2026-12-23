import { _decorator, Animation, Node, UITransform, Vec3 } from 'cc';
import { uiMgr } from '../manager/UIManager';
import { audioMgr } from '../manager/audioManager';
import { audioPath } from '../manager/pathConfig';
import { poolMgr } from '../manager/poolManager';
import { bulletController } from './bulletController';
import { weaponsAnimName, weaponsController, WeaponStats } from './weaponsController';
const { ccclass } = _decorator;

/** 枪械 Spine 使用的动画名称。 */
export enum gunAnimName { idle = 'idle', attack = 'attack', reload = 'reload' }

/** 远程武器控制器：处理弹匣、换弹和子弹生成。 */
@ccclass('gunController')
export class gunController extends weaponsController {
    private spreadAngle = 0;
    /** 武器类型 1/5/6 使用 0，4 使用 1，2/3 使用 2，7 使用 3。 */
    private bulletType = 0;
    protected explodeRange: number | undefined;
    /**当前弹匣内的剩余子弹数量。 */
    private currentAmmo = 0;
    /**当前是否正在换弹。 */
    private isReloading = false;
    /**武器 Spine 中用于确定枪口位置的开火骨骼。 */
    private shootBone: any = null;
    /**武器 Spine 中用于弹出弹壳的 danke 骨骼。 */
    private shellBone: any = null;
    /** 武器下预先放置的枪口火焰，不动态创建。 */
    private gunFireNode: Node = null;
    private gunFireAnimation: Animation = null;
    private tempShellSpawnWorldPos = new Vec3();
    private tempShootRootWorldPos = new Vec3();
    private tempBulletSpawnWorldPos = new Vec3();
    private tempBulletWorldDirection = new Vec3();
    private tempBulletSpreadDirection = new Vec3();
    private tempBulletLocalPos = new Vec3();
    private tempBulletLocalDirection = new Vec3();
    private tempBulletDirectionEndWorldPos = new Vec3();
    private tempBulletDirectionEndLocalPos = new Vec3();

    protected onLoad(): void {
        super.onLoad();
        this.currentAmmo = this.capacity;
        this.gunFireNode = this.node.getChildByName('gunFire');
        this.gunFireAnimation = this.gunFireNode?.getComponent(Animation) ?? null;
        this.hideGunFire();
    }

    protected onDisable(): void {
        this.hideGunFire();
    }

    protected lateUpdate(): void {
        super.lateUpdate();
        if (this.gunFireNode?.active) this.syncGunFirePosition();
    }

    protected resetWeaponSpineBones() {
        super.resetWeaponSpineBones();
        this.shootBone = null;
        this.shellBone = null;
    }

    get ammo() { return this.currentAmmo; }
    get reloading() { return this.isReloading; }

    /** 切走该枪时中断当前换弹，避免隐藏节点的动画回调使换弹状态遗留。 */
    onWeaponUnequipped() {
        this.hideGunFire();
        if (!this.isReloading) return;
        this.isReloading = false;
        this.playIdleAnim();
    }

    /** 切入该枪后，空弹匣立即重新开始换弹。 */
    onWeaponEquipped() {
        if (this.hasInfiniteAmmo) return;
        if (this.isReloading) return;
        if (this.currentAmmo <= 0) this.startReload(false);
    }

    /** 枪械在应用配置后，以新的弹匣容量重新装填。 */
    applyStats(stats: WeaponStats) {
        super.applyStats(stats);
        this.spreadAngle = stats.type === 0 || stats.type === 5 || !Number.isFinite(stats.spreadAngle)
            ? 0 : Math.max(0, stats.spreadAngle);
        switch (stats.type) {
            case 4:
                this.bulletType = 1;
                break;
            case 2:
            case 3:
                this.bulletType = 2;
                break;
            case 7:
                this.bulletType = 3;
                break;
            default:
                this.bulletType = 0;
                break;
        }
        this.isReloading = false;
        this.currentAmmo = this.capacity;
        this.emitAmmoChange();
    }

    /**枪械默认沿本地 -X 方向开火，枪口挂点不参与方向角计算。 */
    protected updateAimRotation() {
        const parentTransform = this.node.parent?.getComponent(UITransform);
        if (!parentTransform || !this.weaponSkeleton) return;
        this.shootBone ??= this.weaponSkeleton.findBone('kaihuo');
        if (!this.shootBone) return;

        parentTransform.convertToNodeSpaceAR(this.tempTargetWorldPos, this.tempTargetParentLocalPos);
        const targetOffsetX = this.tempTargetParentLocalPos.x - this.node.position.x;
        const targetOffsetY = this.tempTargetParentLocalPos.y - this.node.position.y;
        const targetAngle = Math.atan2(targetOffsetY, targetOffsetX) * 180 / Math.PI;
        const forwardAngle = this.node.scale.x < 0 ? 0 : 180;
        let localAngle = targetAngle - forwardAngle;
        localAngle = (localAngle + 180) % 360;
        if (localAngle < 0) localAngle += 360;
        localAngle -= 180;
        this.node.angle = Math.max(-90, Math.min(90, localAngle));
    }

    /** 从枪口创建一枚直线飞行的子弹。 */
    fireBullet(bulletParent: Node, _deltaTime = 0, _fireOnChargeComplete = true) {
        if (!this.prepareFire()) return false;
        if (!this.getShootData(this.tempBulletSpawnWorldPos, this.tempBulletWorldDirection)) return false;
        if (!this.spawnBullet(bulletParent, this.tempBulletSpawnWorldPos, this.tempBulletWorldDirection)) return false;
        this.finishFire(bulletParent);
        return true;
    }

    /** 检查本次开火是否可执行；子类生成全部弹丸后调用 finishFire 统一扣除 1 发弹药。 */
    protected prepareFire() {
        if (this.hasInfiniteAmmo) return true;
        if (this.isReloading) return false;
        if (this.currentAmmo <= 0) {
            this.reload();
            return false;
        }
        return true;
    }

    /** 在指定枪口位置和世界方向创建一枚子弹，不处理弹药、动画或换弹。 */
    protected spawnBullet(bulletParent: Node, spawnWorldPos: Vec3, worldDirection: Vec3) {
        if (!bulletParent || !uiMgr.bulletPrefab) return false;

        this.tempBulletSpreadDirection.set(worldDirection);
        if (this.spreadAngle > 0) {
            const baseAngle = Math.atan2(worldDirection.y, worldDirection.x);
            const angle = baseAngle + (Math.random() - 0.5) * this.spreadAngle * Math.PI / 180;
            this.tempBulletSpreadDirection.set(Math.cos(angle), Math.sin(angle), 0);
        }

        const bulletNode = poolMgr.getBulletNode(uiMgr.bulletPrefab);
        bulletParent.addChild(bulletNode);
        const parentTransform = bulletParent.getComponent(UITransform);
        if (parentTransform) {
            parentTransform.convertToNodeSpaceAR(spawnWorldPos, this.tempBulletLocalPos);
            this.tempBulletDirectionEndWorldPos.set(
                spawnWorldPos.x + this.tempBulletSpreadDirection.x,
                spawnWorldPos.y + this.tempBulletSpreadDirection.y,
                spawnWorldPos.z,
            );
            parentTransform.convertToNodeSpaceAR(this.tempBulletDirectionEndWorldPos, this.tempBulletDirectionEndLocalPos);
            this.tempBulletLocalDirection.set(
                this.tempBulletDirectionEndLocalPos.x - this.tempBulletLocalPos.x,
                this.tempBulletDirectionEndLocalPos.y - this.tempBulletLocalPos.y,
                0,
            );
            bulletNode.setPosition(this.tempBulletLocalPos);
        } else {
            bulletNode.setWorldPosition(spawnWorldPos);
            this.tempBulletLocalDirection.set(this.tempBulletSpreadDirection);
        }

        const bulletComp = bulletNode.getComponent(bulletController);
        if (!bulletComp) {
            poolMgr.putBulletNode(bulletNode);
            return false;
        }
        bulletComp.initStraight(this.tempBulletLocalDirection, this.attack, this.attackRange,
            this.flightSpeed, this.targetPlayer, this.bulletType, this.explodeRange, this.damageSource);
        return true;
    }

    /** 完成本次开火。无论本次生成几枚分裂子弹，均只在此扣除 1 发弹药。 */
    protected finishFire(bulletParent: Node) {
        this.playAttackEffect();
        this.playGunFire();
        if (this.hasInfiniteAmmo) {
            this.playShootAnim(bulletParent);
            return;
        }
        this.currentAmmo--;
        this.emitAmmoChange();
        if (this.currentAmmo <= 0) {
            this.playShootAnim(bulletParent, true);
            this.startReload(true);
        } else {
            this.playShootAnim(bulletParent);
        }
    }

    reload() {
        if (this.hasInfiniteAmmo) return false;
        if (this.isReloading) {
            uiMgr.showTips('正在换弹中...');
            return false;
        }
        if (this.currentAmmo >= this.capacity) {
            uiMgr.showTips('弹夹已满');
            return false;
        }
        return this.startReload(false);
    }

    private startReload(afterCurrentAnimation: boolean) {
        if (this.hasInfiniteAmmo) return false;
        if (this.isReloading || this.currentAmmo >= this.capacity) return false;
        this.isReloading = true;
        audioMgr.playSceneEffect(audioPath.reload);
        this.node.emit('reload-start', this.reloadTime);
        const reloadAnimation = this.weaponSkeleton?.findAnimation(gunAnimName.reload);
        const reloadEntry = this.reloadTime > 0 && reloadAnimation?.duration > 0
            ? (afterCurrentAnimation ? this.queueReloadAnim() : this.playReloadAnim())
            : null;
        if (reloadEntry && this.weaponSkeleton) {
            // 只调整本次换弹轨道，避免影响开火和待机动画的速度。
            reloadEntry.timeScale = reloadAnimation.duration / this.reloadTime;
            this.weaponSkeleton.setTrackCompleteListener(reloadEntry, () => this.finishReload());
        } else {
            this.finishReload();
        }
        return true;
    }

    private finishReload() {
        this.currentAmmo = this.capacity;
        this.isReloading = false;
        this.emitAmmoChange();
        this.playIdleAnim();
    }

    /**通知游戏界面刷新当前弹匣数量。 */
    private emitAmmoChange() {
        this.node.emit('ammo-change', this.currentAmmo);
    }

    protected getShootData(outPosition: Vec3, outDirection: Vec3) {
        if (!this.weaponSkeleton) return false;
        this.shootBone ??= this.weaponSkeleton.findBone('kaihuo');
        if (!this.shootBone) return false;
        this.node.updateWorldTransform();
        this.tempShootRootWorldPos.set(this.shootBone.worldX, this.shootBone.worldY, 0);
        Vec3.transformMat4(this.tempShootRootWorldPos, this.tempShootRootWorldPos, this.node.worldMatrix);
        // 挂点只决定出生位置；本地水平朝左的向量随武器旋转、缩放和翻转转换到世界空间。
        const worldMatrix = this.node.worldMatrix;
        const directionX = -worldMatrix.m00;
        const directionY = -worldMatrix.m01;
        const directionLength = Math.sqrt(directionX * directionX + directionY * directionY);
        if (directionLength <= 0) return false;
        outPosition.set(this.tempShootRootWorldPos);
        outDirection.set(directionX / directionLength, directionY / directionLength, 0);
        return true;
    }

    protected playShootAnim(bulletParent: Node, reloadAfter = false) {
        if (!this.weaponSkeleton?.skeletonData) return;
        this.curWeaponAnimName = weaponsAnimName.attack;
        this.weaponSkeleton.setAnimation(0, gunAnimName.attack, false);
        this.playBulletShell(bulletParent);
        if (!reloadAfter) {
            this.weaponSkeleton.addAnimation(0, gunAnimName.idle, true, 0);
            this.curWeaponAnimName = weaponsAnimName.idle;
        }
    }

    /** 只播放武器下已有的 gunFire；缺少节点、动画或枪口挂点时跳过。 */
    private playGunFire() {
        if (!this.gunFireNode?.isValid || !this.gunFireAnimation?.defaultClip) return;
        if (!this.syncGunFirePosition()) return;
        this.gunFireAnimation.off(Animation.EventType.FINISHED, this.hideGunFire, this);
        this.gunFireAnimation.stop();
        this.gunFireNode.active = true;
        this.gunFireAnimation.once(Animation.EventType.FINISHED, this.hideGunFire, this);
        this.gunFireAnimation.play();
    }

    /** kaihuo 的骨骼坐标位于武器本地空间，火焰随武器一起旋转、翻转。 */
    private syncGunFirePosition(): boolean {
        if (!this.weaponSkeleton?.skeletonData || !this.gunFireNode?.isValid) return false;
        this.shootBone ??= this.weaponSkeleton.findBone('kaihuo');
        if (!this.shootBone) return false;
        this.gunFireNode.setPosition(this.shootBone.worldX + 8, this.shootBone.worldY, 0);
        return true;
    }

    private hideGunFire() {
        if (this.gunFireAnimation?.isValid) {
            this.gunFireAnimation.off(Animation.EventType.FINISHED, this.hideGunFire, this);
            this.gunFireAnimation.stop();
        }
        if (this.gunFireNode?.isValid) this.gunFireNode.active = false;
    }

    /** 在 danke 挂点创建独立弹壳，不受角色后续移动、转向或切枪影响。 */
    private playBulletShell(parent: Node) {
        if (!parent?.isValid || !uiMgr.bulletShellPrefab) return;
        if (!this.weaponSkeleton?.skeletonData) return;
        this.shellBone ??= this.weaponSkeleton.findBone('danke');
        if (!this.shellBone) return;
        this.node.updateWorldTransform();
        this.tempShellSpawnWorldPos.set(this.shellBone.worldX, this.shellBone.worldY, 0);
        Vec3.transformMat4(this.tempShellSpawnWorldPos, this.tempShellSpawnWorldPos, this.node.worldMatrix);

        // 外层保存出生位置和左右翻转，内层由 AnimationClip 控制相对位移与旋转。
        const root = poolMgr.getBulletShellNode(uiMgr.bulletShellPrefab);
        const animation = root.getComponentInChildren(Animation);
        if (!animation?.defaultClip) {
            poolMgr.putBulletShellNode(root);
            console.log('弹壳预制体缺少 Animation 组件或默认动画');
            return;
        }
        root.layer = parent.layer;
        parent.addChild(root);
        root.setWorldPosition(this.tempShellSpawnWorldPos);
        root.setScale(this.node.scale.x < 0 ? -1 : 1, 1, 1);
        const shell = animation.node;
        shell.layer = parent.layer;
        shell.setPosition(0, 0, 0);
        shell.setScale(1, 1, 1);
        shell.angle = 0;
        animation.once(Animation.EventType.FINISHED, () => poolMgr.putBulletShellNode(root));
        animation.play();
    }

    private playReloadAnim() {
        if (!this.weaponSkeleton?.skeletonData) return null;
        this.curWeaponAnimName = gunAnimName.reload;
        return this.weaponSkeleton.setAnimation(0, gunAnimName.reload, false);
    }

    private queueReloadAnim() {
        if (!this.weaponSkeleton?.skeletonData) return null;
        this.curWeaponAnimName = gunAnimName.reload;
        return this.weaponSkeleton.addAnimation(0, gunAnimName.reload, false, 0);
    }
}
