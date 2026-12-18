import { _decorator, Color, instantiate, Node, Sprite, UITransform, Vec3 } from 'cc';
import { roleController } from './roleController';
import { uiMgr } from '../../manager/UIManager';
import { ccTools } from '../../extention/generalTools';
import { audioPath, imgPath } from '../../manager/pathConfig';
import { audioMgr } from '../../manager/audioManager';
import { gm } from '../../manager/gm';
import { skillRangeLineController } from '../indicator/skillRangeLineController';
import { skillRangeRoleController } from '../indicator/skillRangeRoleController';
import { configData } from '../../manager/configData';
import { fogController } from '../fogController';
import { poolMgr } from '../../manager/poolManager';
const { ccclass } = _decorator;

@ccclass('role4')
export class role4 extends roleController {
    private grenadeState: 'idle' | 'aiming' | 'flying' = 'idle';
    private rangeBottom: Node = null;
    private rangeCircle: Node = null;
    private grenade: Node = null;
    private aimOffset = new Vec3();
    private flightStart = new Vec3();
    private flightTarget = new Vec3();
    private flightPosition = new Vec3();
    private readonly aimTarget = new Vec3();
    private readonly aimWorldPosition = new Vec3();
    private flightElapsed = 0;
    private flightDuration = 0;
    private flightHeight = 100;
    private throwRange = 0;
    private displayRange = 0;
    private fogDuration = 0;

    get isGrenadeAiming() { return this.grenadeState === 'aiming'; }
    get isGrenadeArmed() { return false; }

    initData(): void {
        super.initData();
        const cooldown = Number(this.roleLevelData?.initiativeCd);
        this.skill2Cooldown = Number.isFinite(cooldown) ? Math.max(0, cooldown) : 0;
    }

    /** 单次投掷，投出即开始冷却，不等待落地。 */
    useSkill2(): boolean {
        if (!this.beginGrenadeAim(false)) return false;
        return this.confirmGrenadeThrow();
    }

    /** 主动数值：[投掷范围，落点轮盘显示范围，烟雾持续时间]。 */
    beginGrenadeAim(showRange = true): boolean {
        if (gm.isGamePause || this.hp <= 0 || this.grenadeState !== 'idle' || this.isSkillCooling(2)
            || !this.bottomEffectNode?.activeInHierarchy || !this.node.parent?.getComponent(UITransform)
            || showRange && (!uiMgr.roleSkillRangeBottomPrefab || !uiMgr.roleSkillRangeCirclePrefab)
            || !uiMgr.gameSpriteItemPrefab || !uiMgr.fogPrefab) return false;
        let values: number[];
        try { values = JSON.parse(this.roleLevelData?.initiativeValue ?? '[]'); } catch { return false; }
        if (!Array.isArray(values) || values.length !== 3 || !values.every(value => Number.isFinite(Number(value)))) return false;
        [this.throwRange, this.displayRange, this.fogDuration] = values.map(Number);
        if (this.throwRange <= 0 || this.displayRange <= 0 || this.fogDuration <= 0) return false;
        this.grenadeState = 'aiming';
        if (showRange) this.createAimNodes();
        this.initGrenadeAimPosition();
        return true;
    }

    private createAimNodes(): void {
        this.rangeBottom = instantiate(uiMgr.roleSkillRangeBottomPrefab);
        this.rangeCircle = instantiate(uiMgr.roleSkillRangeCirclePrefab);
        this.bottomEffectNode.addChild(this.rangeBottom);
        this.bottomEffectNode.addChild(this.rangeCircle);
        for (const [node, radius] of [[this.rangeBottom, this.throwRange], [this.rangeCircle, this.displayRange]] as [Node, number][]) {
            node.layer = this.bottomEffectNode.layer;
            node.setPosition(0, 0, 0);
            const sprite = node.getComponent(Sprite);
            if (sprite) sprite.sizeMode = Sprite.SizeMode.CUSTOM;
            node.getComponent(UITransform)?.setContentSize(radius * 2, radius * 2);
            const rangeColor = new Color(configData.roleRangeColor[0]);
            if (sprite) sprite.color = rangeColor;
            node.getComponent(skillRangeLineController)?.init(rangeColor);
            node.getComponent(skillRangeRoleController)?.init(radius);
        }
    }

    /** 每次展开默认选择脚底，拖动轮盘时再调整落点。 */
    private initGrenadeAimPosition(): void {
        this.aimOffset.set(0, 0, 0);
        this.refreshAimCircle();
    }

    /** 同步投掷落点的默认 / 取消样式。 */
    setGrenadeAimCancelled(isCancelled: boolean): void {
        this.rangeBottom?.getComponent(skillRangeLineController)?.setColor(
            new Color(configData.roleRangeColor[isCancelled ? 1 : 0]));
        this.rangeCircle?.getComponent(skillRangeRoleController)?.setForbidden(isCancelled);
    }

    updateGrenadeAim(x: number, y: number): void {
        if (!this.isGrenadeAiming) return;
        const scale = this.throwRange / Math.max(1, Math.sqrt(x * x + y * y));
        this.aimOffset.set(x * scale, y * scale, 0);
        this.refreshAimCircle();
    }

    /** 以地图坐标计算落点，再转换到挂点，避免角色朝向镜像反转瞄准方向。 */
    private refreshAimCircle(): void {
        if (!this.rangeCircle?.isValid || !this.node.parent?.isValid) return;
        const parent = this.node.parent.getComponent(UITransform);
        const target = this.aimTarget.set(this.node.position.x + this.aimOffset.x, this.node.position.y + this.aimOffset.y, this.node.position.z);
        parent.convertToWorldSpaceAR(target, this.aimWorldPosition);
        this.rangeCircle.setWorldPosition(this.aimWorldPosition);
    }

    confirmGrenadeThrow(): boolean {
        if (!this.isGrenadeAiming) return false;
        if (gm.isGamePause || this.hp <= 0 || !this.node.parent?.activeInHierarchy) {
            this.cancelGrenadeAim();
            return false;
        }
        this.flightStart.set(this.node.position);
        this.flightTarget.set(this.flightStart.x + this.aimOffset.x, this.flightStart.y + this.aimOffset.y, this.flightStart.z);
        this.clearAimNodes();
        this.grenade = poolMgr.getGameSpriteNode(uiMgr.gameSpriteItemPrefab);
        this.node.parent.addChild(this.grenade);
        this.grenade.layer = this.node.layer;
        this.grenade.setPosition(this.flightStart);
        const sprite = this.grenade.getComponent(Sprite);
        if (sprite) {
            sprite.sizeMode = Sprite.SizeMode.RAW;
            sprite.color = new Color('#FFFFFF');
            void ccTools.loadImg(sprite, imgPath.smokeBomb);
        }
        this.flightElapsed = 0;
        const distance = Vec3.distance(this.flightStart, this.flightTarget);
        this.flightDuration = distance / configData.throwFlightSpeed;
        this.flightHeight = Math.max(60, distance * 0.4);
        this.grenadeState = 'flying';
        this.startSkillCooldown(2);
        this.interruptDrugUse();
        return true;
    }

    cancelGrenadeAim(): void {
        if (!this.isGrenadeAiming) return;
        this.clearAimNodes();
        this.grenadeState = 'idle';
    }

    protected update(dt: number): void {
        super.update(dt);
        if (this.hp <= 0) { this.clearGrenade(); return; }
        if (gm.isGamePause || dt <= 0) return;
        if (this.grenadeState !== 'flying' || !this.grenade?.isValid) return;
        this.flightElapsed = Math.min(this.flightDuration, this.flightElapsed + dt);
        const t = this.flightDuration > 0 ? this.flightElapsed / this.flightDuration : 1;
        Vec3.lerp(this.flightPosition, this.flightStart, this.flightTarget, t);
        this.flightPosition.y += 4 * this.flightHeight * t * (1 - t);
        this.grenade.setPosition(this.flightPosition);
        this.grenade.angle = -360 * configData.throwRotationsPerSecond * this.flightElapsed;
        if (t >= 1) this.createFog();
    }

    protected lateUpdate(dt: number): void {
        super.lateUpdate(dt);
        if (this.isGrenadeAiming) this.refreshAimCircle();
    }

    private createFog(): void {
        const bottom = this.gameComp?.gameUIBottom;
        if (!bottom?.activeInHierarchy) {
            this.clearGrenade();
            return;
        }
        const fog = instantiate(uiMgr.fogPrefab);
        bottom.addChild(fog);
        fog.setWorldPosition(this.grenade.worldPosition);
        // 每团烟雾独立记录持续时间和一次性清除效果，显示范围不改变预制体的进入区域。
        fog.getComponent(fogController).init(this.fogDuration);
        audioMgr.playSkillEffect(audioPath.fogExplosion);
        this.clearGrenade();
    }

    private clearAimNodes(): void {
        if (this.rangeBottom?.isValid) this.rangeBottom.destroy();
        if (this.rangeCircle?.isValid) this.rangeCircle.destroy();
        this.rangeBottom = null;
        this.rangeCircle = null;
    }

    private clearGrenade(): void {
        this.clearAimNodes();
        if (this.grenade?.isValid) {
            const sprite = this.grenade.getComponent(Sprite);
            if (sprite) ccTools.cancelAssetLoad(sprite);
            poolMgr.putGameSpriteNode(this.grenade);
        }
        this.grenade = null;
        this.grenadeState = 'idle';
    }

    protected onDisable(): void {
        super.onDisable();
        this.clearGrenade();
    }

    playDeath(onComplete?: () => void) {
        this.clearGrenade();
        super.playDeath(onComplete);
    }
}
