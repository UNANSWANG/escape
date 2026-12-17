import { _decorator, Animation, Component, instantiate, Label, Mat4, Node, sp, Sprite, tween, Tween, UIOpacity, UITransform, Vec3 } from 'cc';
import { enemyMgr } from '../../manager/enemyManager';
import { rectangularMoveFraction } from '../staticCollisionMover';
import { UIGame, StaticCollisionShape } from '../../UIPage/UIGame';
import { configData, GameEvent, playerCommonConfig, SaveKey } from '../../manager/configData';
import { ccStorageTools } from '../../extention/storageTools';
import { gm } from '../../manager/gm';
import { gunController } from '../gunController';
import { knifeController } from '../knifeController';
import { shotgunController } from '../shotgunController';
import { grenadeController } from '../grenadeController';
import { sniperController } from '../sniperController';
import { weaponsController } from '../weaponsController';
import { uiMgr } from '../../manager/UIManager';
import { JsonRoleData, roleConfig } from '../../json/jsonRole';
import { commonConfig } from '../../json/jsonCommon';
import { JsonRoleLevelData, roleLevelConfig } from '../../json/jsonRoleLevel';
import { weaponsConfig } from '../../json/jsonWeapons';
import { equipmentConfig } from '../../json/jsonEquipment';
import { pData } from '../../manager/playerData';
import { ccTools } from '../../extention/generalTools';
import { syringeController } from '../syringeController';
import { audioPath, getRoleResourceId, imgPath, spinePath } from '../../manager/pathConfig';
import { audioMgr } from '../../manager/audioManager';
import { playerMgr } from '../../manager/playerManager';
import { smokeMgr } from '../../manager/smokeManager';
import type { EnemyTarget } from '../../manager/enemyManager';
const { ccclass } = _decorator;

/**主动技能持续进度：剩余秒数、是否生效、本次最大持续秒数。 */
export const skill2RemainEvent = 'skill2-remain-update';

export enum roleAnimName {
    idle = 'idle',
    move = 'move',
    run = 'run',
    die = 'die',
    /**使用技能1 */
    useSkill1 = 'skill1',
}

export enum roleType {
    /**突进 */
    advance = 'advance',
    /**治疗 */
    heal = 'heal',
    /**肉盾 */
    shield = 'shield',
    /**功能 */
    function = 'function',
}

/** 角色战斗状态。 */
export enum roleBattleState {
    /**非战斗状态 */
    nonCombat = 'nonCombat',
    /**战斗状态 */
    combat = 'combat',
}

@ccclass('roleController')
export class roleController extends Component {
    get isAI(): boolean { return false; }

    get isPlayer(): boolean { return !this.isAI; }

    aiDetectRange = 0;
    aiDamageRatio = 1;
    /**人机武器攻击间隔倍率，未配置时为 1。 */
    aiAttackIntervalRatio = 1;

    /** AI 装备槽存储 itemId，不读取玩家装备；缺省槽位表示未装备。 */
    private aiEquipmentIds: number[] = [-1, -1, -1, -1, -1];

    setAIEquipment(weaponId: number, helmetId?: number, armorId?: number) {
        const equippedId = (id: number) => Number.isInteger(id) && id >= 0 ? id : -1;
        this.aiEquipmentIds = [equippedId(weaponId), -1, -1, equippedId(helmetId), equippedId(armorId)];
        this.refreshEquipmentDisplay();
    }

    private get equipmentIds(): number[] {
        return this.isAI ? this.aiEquipmentIds : pData.equipmentIds;
    }

    /**角色当前游戏内 id */
    roleId = 0;
    /**角色皮肤 id */
    skinId = 0;
    /**角色未计算武器倍率前的原始移速。 */
    private originalMoveSpeed = 0;
    /**游戏界面脚本 */
    gameComp: UIGame = null;
    /** 静态障碍物候选列表与坐标临时量，由所有角色各自复用。 */
    private moveCollisionCandidates: StaticCollisionShape[] = [];
    private moveLocalPoint = new Vec3();
    private moveWorldPoint = new Vec3();
    private moveWorldOrigin = new Vec3();
    private moveInverseParent = new Mat4();
    private moveContactNormal = new Vec3();
    private slideMoveFraction = 1;
    /** 角色脚下的移动碰撞区域，由预制体 colliderBox 控制尺寸与位置。 */
    private moveCollider: UITransform = null;
    /**角色当前播放的动画名 */
    protected curRoleAnimName = '';
    private isPlayingDeath = false;
    /** 根据当前移动动画切换烟雾，持续播放时不重复启动。 */
    private moveSmokeNode: Node = null;
    private moveSmokeAnim: Animation = null;
    private isMoveSmokePlaying = false;

    /**角色类型 */
    roleType: roleType = roleType.advance;
    /** 角色本体 Spine。 */
    roleAnim: sp.Skeleton = null;
    /** Dedicated damage bounds, cached from hitArea. */
    hitArea: UITransform = null;
    interactArea: UITransform = null;
    private loadedAppearanceRoleId: number = null;
    private appearanceLoad: { roleId: number; promise: Promise<void> } = null;
    private appearanceOpacity: UIOpacity = null;
    private visibleAppearanceOpacity = 255;
    /** 角色头顶名称文本。 */
    roleNameLab: Label = null;
    /** 打药剩余时间文本。 */
    private remainTimeLab: Label = null;
    /** 打药倒计时容器及其子节点的环形进度。 */
    private remainCircle: Node = null;
    private remainCircleFill: Sprite = null;
    /**角色最底层的特效挂点。 */
    bottomEffectNode: Node = null;
    /**武器层下方的中层特效挂点。 */
    centerEffectNode: Node = null;
    /**角色身上的上层特效挂点。 */
    topEffectNode: Node = null;
    /**首次打药时创建，后续只重播和隐藏。 */
    private syringeComp: syringeController = null;
    /** 枪节点上的枪械控制器。 */
    /** 武器根节点下的全部武器控制器：主武器、副武器、近战武器。 */
    private weaponComps: Array<weaponsController | null> = [];
    /** 主武器、副武器、近战武器的显示节点，索引与 equipmentIds 前三项一致。 */
    private weaponNodes: Array<Node | null> = [];
    /** 当前激活的武器控制器。 */
    private currentWeaponComp: weaponsController = null;
    /** 当前装备为枪械时的专用控制器，供既有射击和换弹逻辑使用。 */
    private gunComp: gunController = null;
    /**当前战斗状态。 */
    private battleState: roleBattleState = roleBattleState.nonCombat;
    /**战斗状态剩余时间，攻击松开或成功开火时刷新。 */
    private combatRemainTime = 0;
    /**是否正在按住攻击键。按住期间保持战斗状态，但不逐帧刷新计时。 */
    private isAttackHeld = false;
    /**技能1的持续时长（秒）。 */
    skill1Duration = 5;
    /**技能1的速度倍率 */
    skill1SpeedScale = 1.2;
    /**通用技能1是否正在生效。专属角色重写 useSkill1 时不使用此状态。 */
    private isUsingCommonSkill1 = false;
    /**通用技能1剩余持续时间（秒）。 */
    private commonSkill1RemainTime = 0;
    /**技能1冷却时间 */
    skill1Cooldown = 15;
    /**技能2冷却时间 */
    skill2Cooldown = 30;
    /**技能1剩余冷却时间。 */
    private skill1CooldownRemaining = 0;
    /**技能2剩余冷却时间。 */
    private skill2CooldownRemaining = 0;
    /**角色最大血量 */
    maxHp = 100;
    /**角色当前血量 */
    hp = 0;
    private hasLowHpVibrated = false;
    /** 角色护甲值上限。 */
    maxDefenseValue = 0;
    /** 角色当前护甲值。 */
    defenseValue = 0;
    /** 角色总免伤百分比。 */
    damageImmunity = 0;
    /**受到治疗时的效果倍率，1 为原始治疗量，1.2 表示增加 20%。 */
    get healingEffectScale(): number { return 1; }
    /**受到伤害时的效果倍率，1 为原始伤害，0.85 表示减少 15%。 */
    get damageTakenScale(): number { return 1; }
    /**血量节点 */
    hpNode: Node = null;
    /**当前血量图片 */
    hpBar: Sprite = null;
    /**血量虚影 */
    baseHp: Sprite = null;
    /**血量虚影追赶动画时长 */
    private hpShadowDuration = 0.3;
    /**护甲节点 */
    defenseNode: Node = null;
    /**当前护甲图片 */
    defenseBar: Sprite = null;
    /**护甲虚影 */
    baseDefense: Sprite = null;
    /**护甲虚影追赶动画时长 */
    private defenseShadowDuration = 0.3;
    /**角色数据 */
    roleData: JsonRoleData = null;
    /**当前角色存档等级对应的被动和主动技能配置 */
    roleLevelData: JsonRoleLevelData = null;
    /**是否正在使用药品。 */
    private isUsingDrug = false;
    /**本次打药剩余时间（秒）。 */
    private drugRemainTime = 0;
    /**本次打药总时间（秒），用于计算环形进度。 */
    private drugDuration = 0;
    /**本次药品恢复的最大生命值比例。 */
    private drugHealPercent = 0;
    /**药品成功使用后的回调。 */
    private drugCompleteCallback: (() => void) = null;

    /** 缓存角色自身与子节点组件。 */
    protected onLoad(): void {
        this.setAppearanceVisible(false);
        this.bottomEffectNode = this.node.getChildByName('bottomEffectNode');
        this.centerEffectNode = this.node.getChildByName('centerEffectNode');
        this.topEffectNode = this.node.getChildByName('topEffectNode');
        this.moveCollider = this.node.getChildByName('colliderBox')?.getComponent(UITransform);
        if (!this.moveCollider) console.warn('角色预制体缺少 colliderBox 或 UITransform，无法进行移动碰撞检测');
        this.roleAnim = this.node.getChildByName('roleAnim')?.getComponent(sp.Skeleton);
        this.hitArea = this.node.getChildByName('hitArea')?.getComponent(UITransform);
        this.interactArea = this.node.getChildByName('interactArea')?.getComponent(UITransform);
        this.moveSmokeNode = this.node.getChildByPath('roleAnim/moveSmoke');
        this.moveSmokeAnim = this.moveSmokeNode?.getComponent(Animation);
        this.setMoveSmokeVisible(false);
        this.roleNameLab = this.node.getChildByName('roleNameLab')?.getComponent(Label);
        this.remainTimeLab = this.node.getChildByName('remainTimeLab')?.getComponent(Label);
        if (this.remainTimeLab) this.remainTimeLab.node.active = false;
        this.remainCircle = this.node.getChildByName('remainCircle');
        this.remainCircleFill = this.remainCircle?.getChildByName('circle')?.getComponent(Sprite);
        if (this.remainCircle) this.remainCircle.active = false;
        if (this.remainCircleFill) this.remainCircleFill.fillRange = 0;
        this.hpNode = this.node.getChildByName('hpNode');
        this.hpBar = this.hpNode?.getChildByName('bar')?.getComponent(Sprite);
        this.baseHp = this.hpNode?.getChildByName('base')?.getComponent(Sprite);
        this.defenseNode = this.node.getChildByName('defenseNode');
        this.defenseBar = this.defenseNode?.getChildByName('bar')?.getComponent(Sprite);
        this.baseDefense = this.defenseNode?.getChildByName('base')?.getComponent(Sprite);
        const weaponRoot = this.node.getChildByName('weapons');
        const weaponNodes = ['weapons_0', 'weapons_1', 'weapons_2'];
        this.weaponNodes = weaponNodes.map((name) => weaponRoot?.getChildByName(name) ?? null);
        this.weaponComps = this.weaponNodes.map((node) => node?.getComponent(weaponsController) ?? null);
        this.currentWeaponComp = this.weaponComps.find((weapon) => weapon?.node.activeInHierarchy) ?? null;
        this.gunComp = this.currentWeaponComp?.node.getComponent(gunController) ?? null;
        this.refreshEquipmentDisplay();
        gm.Event.on(GameEvent.refreshEquipmentDisplay, this.refreshEquipmentDisplay, this);
        gm.Event.on(GameEvent.loadTable, this.onTableLoad, this);
    }

    protected onDestroy(): void {
        if (this.baseHp) Tween.stopAllByTarget(this.baseHp);
        if (this.baseDefense) Tween.stopAllByTarget(this.baseDefense);
        // 节点销毁阶段组件引用可能仍存在，但 component.node 已经为空，此处只释放回调数据。
        this.drugCompleteCallback = null;
        gm.Event.off(GameEvent.refreshEquipmentDisplay, this.refreshEquipmentDisplay, this);
        gm.Event.off(GameEvent.loadTable, this.onTableLoad, this);
    }

    /** 玩家自身跟随仓库装备显示设置，AI 始终显示装备图片。 */
    private refreshEquipmentDisplay(): void {
        const isVisible = this.isAI || ccStorageTools.getNumberData(SaveKey.isShowEquipment) !== 1;
        const roleAnimNode = this.node.getChildByName('roleAnim');
        ['head', 'armor'].forEach((name, index) => {
            const sprite = roleAnimNode?.getChildByName(name)?.getChildByName('img')?.getComponent(Sprite);
            if (!sprite) return;
            const equipmentData = equipmentConfig.getDataByItemId(this.equipmentIds[index + 3]);
            ccTools.cancelAssetLoad(sprite);
            sprite.spriteFrame = null;
            sprite.node.active = isVisible && !!equipmentData;
            if (equipmentData) ccTools.loadImg(sprite, imgPath.equipment + equipmentData.itemId);
        });
    }

    /**当前装备的枪械组件 */
    get gunController() {
        return this.gunComp;
    }

    /** 当前激活的通用武器控制器；近战武器和枪械均通过此入口访问共同行为。 */
    get weaponsController() {
        return this.currentWeaponComp;
    }

    get currentWeaponSlotIndex() {
        return this.currentWeaponComp ? this.weaponComps.indexOf(this.currentWeaponComp) : -1;
    }

    /**获取指定装备槽位的武器控制器。 */
    getWeaponController(slotIndex: number) {
        return this.weaponComps[slotIndex] ?? null;
    }

    /**指定武器槽是否已装备武器。 */
    private hasEquippedWeapon(slotIndex: number) {
        const weaponId = this.equipmentIds[slotIndex];
        return slotIndex >= 0 && slotIndex < this.weaponNodes.length
            && Number.isInteger(weaponId) && weaponId >= 0;
    }

    /**
     * 切换当前装备槽位：0 为主武器、1 为副武器、2 为近战武器。
     * 即使近战控制器尚未实现，也会正确切换武器节点显示。
     */
    equipWeapon(slotIndex: number) {
        const targetNode = this.weaponNodes[slotIndex];
        const targetWeapon = this.weaponComps[slotIndex];
        if (!targetNode || !targetWeapon || !this.hasEquippedWeapon(slotIndex)) return false;
        const isWeaponChanged = targetNode !== this.currentWeaponComp?.node;
        if (isWeaponChanged) this.gunComp?.onWeaponUnequipped();

        this.weaponNodes.forEach((node, index) => {
            if (node) node.active = index === slotIndex;
        });
        this.currentWeaponComp = targetWeapon;
        this.gunComp = this.currentWeaponComp?.node.getComponent(gunController) ?? null;
        this.updateWeaponViewScale();

        if (this.currentWeaponComp) {
            this.syncCurrentWeaponDefaultPose();
            this.currentWeaponComp.playIdleAnim();
        }
        return true;
    }

    /** UI 完成换弹事件绑定后调用，处理当前枪械的切入状态。 */
    onCurrentWeaponEquipped() {
        this.gunComp?.onWeaponEquipped();
        this.currentWeaponComp?.node.getComponent(sniperController)
            ?.setAttackHeld(this.isAttackHeld, this.gameComp?.gameUINode);
    }

    /**
     * 立即同步当前武器到角色挂点，并按角色当前朝向设置默认角度。
     * 枪械在攻击时会在此基础上被 aimAt 覆盖为瞄准角度；刀始终保持该默认角度。
     */
    syncCurrentWeaponDefaultPose() {
        if (!this.currentWeaponComp) return;
        this.currentWeaponComp.bindToRole(this.roleAnim);
        const directionX = this.roleAnim?.node?.scale.x < 0 ? 1 : -1;
        this.currentWeaponComp.setFacingByHorizontal(directionX);
        this.currentWeaponComp.resetRotation(true);
    }

    /**基础移速属性：角色原始移速 × 当前武器速度倍率。 */
    protected get baseMoveSpeed() {
        return this.originalMoveSpeed * (this.currentWeaponComp?.moveSpeedScale ?? 1);
    }

    /**当前移速：在基础移速属性上叠加通用技能1倍率。 */
    get moveSpeed() {
        return this.baseMoveSpeed
            * (this.isUsingCommonSkill1 ? this.skill1SpeedScale : 1);
    }

    /** 使用 colliderBox 范围移动；玩家和 AI 均可调用，返回实际移动的本地坐标偏移。 */
    moveWithStaticCollision(deltaX: number, deltaY: number, out: Vec3) {
        out.set(0, 0, 0);
        if (!this.moveCollider || (!deltaX && !deltaY)) return out;
        if (!this.gameComp) {
            this.node.setPosition(this.node.position.x + deltaX, this.node.position.y + deltaY, this.node.position.z);
            out.set(deltaX, deltaY, 0);
            return out;
        }

        const bounds = this.moveCollider.getBoundingBoxToWorld();
        const parentMatrix = this.node.parent?.worldMatrix;
        const start = this.node.position;
        const startX = start.x, startY = start.y;
        this.moveLocalPoint.set(start.x, start.y, start.z);
        if (parentMatrix) Vec3.transformMat4(this.moveWorldOrigin, this.moveLocalPoint, parentMatrix);
        else this.moveWorldOrigin.set(this.moveLocalPoint);
        this.moveLocalPoint.set(start.x + deltaX, start.y + deltaY, start.z);
        if (parentMatrix) Vec3.transformMat4(this.moveWorldPoint, this.moveLocalPoint, parentMatrix);
        else this.moveWorldPoint.set(this.moveLocalPoint);
        const worldDeltaX = this.moveWorldPoint.x - this.moveWorldOrigin.x;
        const worldDeltaY = this.moveWorldPoint.y - this.moveWorldOrigin.y;

        // 贴边后的位移可能偏离原输入方向，因此候选范围按总移动长度扩展。
        const reach = Math.hypot(worldDeltaX, worldDeltaY) + 1;
        this.gameComp.queryStaticColliders(bounds.x - reach, bounds.y - reach,
            bounds.x + bounds.width + reach, bounds.y + bounds.height + reach, this.moveCollisionCandidates);
        // 已经陷入障碍物时先脱困，避免起点重叠导致移动距离始终为零。
        if (this.isPlayer && this.intersectsStaticShape(bounds.x, bounds.y, bounds.width, bounds.height)
            && this.recoverFromStaticCollision(bounds.x, bounds.y, bounds.width, bounds.height)) {
            out.set(this.node.position.x - startX, this.node.position.y - startY, 0);
            return out;
        }
        let x = bounds.x, y = bounds.y;
        let remainingX = worldDeltaX, remainingY = worldDeltaY;
        // 一次接触可沿边滑动；最多再处理两个相邻边或墙角。
        for (let contact = 0; contact < 3; contact++) {
            if (Math.abs(remainingX) + Math.abs(remainingY) < 0.0001) break;
            const fraction = contact === 0
                ? this.allowedMoveFraction(x, y, bounds.width, bounds.height, remainingX, remainingY)
                : this.slideMoveFraction;
            x += remainingX * fraction;
            y += remainingY * fraction;
            if (fraction >= 1) break;
            remainingX *= 1 - fraction;
            remainingY *= 1 - fraction;
            if (!this.findSlideNormal(x, y, bounds.width, bounds.height,
                remainingX, remainingY, this.moveContactNormal)) break;
            const inward = remainingX * this.moveContactNormal.x + remainingY * this.moveContactNormal.y;
            if (inward >= -0.0001) break;
            remainingX -= inward * this.moveContactNormal.x;
            remainingY -= inward * this.moveContactNormal.y;
        }
        this.moveWorldPoint.set(this.moveWorldOrigin.x + x - bounds.x,
            this.moveWorldOrigin.y + y - bounds.y, this.moveWorldOrigin.z);
        if (parentMatrix) {
            Mat4.invert(this.moveInverseParent, parentMatrix);
            Vec3.transformMat4(this.moveLocalPoint, this.moveWorldPoint, this.moveInverseParent);
        } else {
            this.moveLocalPoint.set(this.moveWorldPoint);
        }
        this.node.setPosition(this.moveLocalPoint.x, this.moveLocalPoint.y, start.z);
        this.gameComp.keepNodeInsideMap(this.node);
        // 坐标转换和地图边界校正后的真实落点也必须可走，避免误差将贴边位置推入墙内。
        const finalBounds = this.moveCollider.getBoundingBoxToWorld();
        this.gameComp.queryStaticColliders(finalBounds.x, finalBounds.y,
            finalBounds.x + finalBounds.width, finalBounds.y + finalBounds.height, this.moveCollisionCandidates);
        if (this.intersectsStaticShape(finalBounds.x, finalBounds.y, finalBounds.width, finalBounds.height)) {
            this.node.setPosition(startX, startY, start.z);
        }
        out.set(this.node.position.x - startX, this.node.position.y - startY, 0);
        return out;
    }

    /** 搜索碰撞盒可放置区域的边界，选择距离当前位置最近且位于地图内的空位。 */
    private recoverFromStaticCollision(x: number, y: number, width: number, height: number) {
        const origin = this.node.worldPosition.clone();
        const mapMin = new Vec3(-Number.MAX_SAFE_INTEGER, -Number.MAX_SAFE_INTEGER, origin.z);
        const mapMax = new Vec3(Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER, origin.z);
        this.gameComp.clampWorldPointToMap(this.node, mapMin, mapMin);
        this.gameComp.clampWorldPointToMap(this.node, mapMax, mapMax);
        // 使用碰撞盒左下角坐标搜索，保留碰撞盒相对角色根节点的偏移。
        const minX = mapMin.x + x - origin.x, minY = mapMin.y + y - origin.y;
        const maxX = mapMax.x + x - origin.x, maxY = mapMax.y + y - origin.y;
        const maxRadius = Math.max(Math.hypot(minX - x, minY - y), Math.hypot(maxX - x, minY - y),
            Math.hypot(minX - x, maxY - y), Math.hypot(maxX - x, maxY - y));
        const candidates: StaticCollisionShape[] = [];
        const padding = 0.01;
        let radius = Math.min(Math.max(width, height, 16), maxRadius);
        while (true) {
            this.gameComp.queryStaticColliders(x - radius - padding, y - radius - padding,
                x + width + radius + padding, y + height + radius + padding, candidates);
            const segments: Array<{ ax: number; ay: number; bx: number; by: number }> = [];
            const addSegment = (ax: number, ay: number, bx: number, by: number) => {
                if (Math.max(ax, bx) < x - radius || Math.min(ax, bx) > x + radius
                    || Math.max(ay, by) < y - radius || Math.min(ay, by) > y + radius) return;
                segments.push({ ax, ay, bx, by });
            };
            const addRect = (left: number, bottom: number, right: number, top: number) => {
                addSegment(left, bottom, right, bottom);
                addSegment(right, bottom, right, top);
                addSegment(right, top, left, top);
                addSegment(left, top, left, bottom);
            };
            addRect(minX, minY, maxX, maxY);
            for (const shape of candidates) {
                if (!shape.points) {
                    addRect(shape.minX - width - padding, shape.minY - height - padding,
                        shape.maxX + padding, shape.maxY + padding);
                    continue;
                }
                // 障碍物与角色矩形的 Minkowski 和：平移各条边，补上顶点处的矩形边。
                // 内部边段由精确相交检测剔除，因此也支持凹多边形和重叠障碍物。
                const offsets = [
                    { x: -width - padding, y: -height - padding },
                    { x: padding, y: -height - padding },
                    { x: padding, y: padding },
                    { x: -width - padding, y: padding },
                ];
                for (let i = 0; i < shape.points.length; i++) {
                    const a = shape.points[i], b = shape.points[(i + 1) % shape.points.length];
                    for (const offset of offsets) {
                        addSegment(a.x + offset.x, a.y + offset.y, b.x + offset.x, b.y + offset.y);
                    }
                    addRect(a.x - width - padding, a.y - height - padding, a.x + padding, a.y + padding);
                }
            }
            let bestDistance = Infinity, bestX = x, bestY = y;
            const consider = (px: number, py: number) => {
                if (px < minX || px > maxX || py < minY || py > maxY) return;
                const distance = (px - x) ** 2 + (py - y) ** 2;
                if (distance > radius * radius || distance >= bestDistance
                    || this.intersectsStaticShape(px, py, width, height, candidates)) return;
                bestDistance = distance;
                bestX = px;
                bestY = py;
            };
            for (let i = 0; i < segments.length; i++) {
                const a = segments[i];
                const dx = a.bx - a.ax, dy = a.by - a.ay;
                const lengthSquared = dx * dx + dy * dy;
                const t = lengthSquared > 0
                    ? Math.max(0, Math.min(1, ((x - a.ax) * dx + (y - a.ay) * dy) / lengthSquared)) : 0;
                consider(a.ax + dx * t, a.ay + dy * t);
                consider(a.ax, a.ay);
                consider(a.bx, a.by);
                // 最近的有效边界可能是障碍物之间、或障碍物与地图边缘的交点。
                for (let j = 0; j < i; j++) {
                    const b = segments[j];
                    if (Math.max(a.ax, a.bx) < Math.min(b.ax, b.bx)
                        || Math.min(a.ax, a.bx) > Math.max(b.ax, b.bx)
                        || Math.max(a.ay, a.by) < Math.min(b.ay, b.by)
                        || Math.min(a.ay, a.by) > Math.max(b.ay, b.by)) continue;
                    const ex = b.bx - b.ax, ey = b.by - b.ay;
                    const cross = dx * ey - dy * ex;
                    if (Math.abs(cross) < 0.0000001) continue;
                    const ax = b.ax - a.ax, ay = b.ay - a.ay;
                    const ta = (ax * ey - ay * ex) / cross;
                    const tb = (ax * dy - ay * dx) / cross;
                    if (ta >= 0 && ta <= 1 && tb >= 0 && tb <= 1) {
                        consider(a.ax + dx * ta, a.ay + dy * ta);
                    }
                }
            }
            if (bestDistance < Infinity) {
                this.node.setWorldPosition(origin.x + bestX - x, origin.y + bestY - y, origin.z);
                return true;
            }
            // 整张地图没有可容纳角色的位置时保持原位，避免无限搜索或传送出地图。
            if (radius >= maxRadius) return false;
            radius = Math.min(radius * 2, maxRadius);
        }
    }

    private allowedMoveFraction(x: number, y: number, width: number, height: number, dx: number, dy: number) {
        const rectangularFraction = rectangularMoveFraction(x, y, width, height, dx, dy, this.moveCollisionCandidates);
        if (rectangularFraction !== null) return rectangularFraction;
        if (!this.sweepIntersectsStaticShape(x, y, width, height, dx, dy, 1)) return 1;
        if (this.intersectsStaticShape(x, y, width, height)) return 0;
        let low = 0, high = 1;
        for (let i = 0; i < 12; i++) {
            const middle = (low + high) * 0.5;
            if (this.sweepIntersectsStaticShape(x, y, width, height, dx, dy, middle)) high = middle;
            else low = middle;
        }
        return low;
    }

    private sweepIntersectsStaticShape(x: number, y: number, width: number, height: number,
        dx: number, dy: number, fraction: number) {
        dx *= fraction;
        dy *= fraction;
        const left = Math.min(x, x + dx), bottom = Math.min(y, y + dy);
        const right = Math.max(x + width, x + width + dx);
        const top = Math.max(y + height, y + height + dy);
        for (const shape of this.moveCollisionCandidates) {
            if (right <= shape.minX || left >= shape.maxX || top <= shape.minY || bottom >= shape.maxY) continue;
            if (!shape.points) {
                if (this.sweptRectIntersectsRect(x, y, width, height, dx, dy, shape)) return true;
            } else if (this.sweptRectIntersectsPolygon(x, y, width, height, dx, dy, shape.points)) {
                return true;
            }
        }
        return false;
    }

    /** 移动矩形与静态矩形的连续相交检测。 */
    private sweptRectIntersectsRect(x: number, y: number, width: number, height: number,
        dx: number, dy: number, shape: StaticCollisionShape) {
        let enter = 0, exit = 1;
        if (!dx) {
            if (x + width <= shape.minX || x >= shape.maxX) return false;
        } else {
            enter = Math.max(enter, Math.min((shape.minX - x - width) / dx, (shape.maxX - x) / dx));
            exit = Math.min(exit, Math.max((shape.minX - x - width) / dx, (shape.maxX - x) / dx));
        }
        if (!dy) {
            if (y + height <= shape.minY || y >= shape.maxY) return false;
        } else {
            enter = Math.max(enter, Math.min((shape.minY - y - height) / dy, (shape.maxY - y) / dy));
            exit = Math.min(exit, Math.max((shape.minY - y - height) / dy, (shape.maxY - y) / dy));
        }
        return enter + 0.000000001 < exit;
    }

    /** 检测多边形边是否进入矩形扫过区域的内部，包含边界对齐和穿过顶点的情况。 */
    private sweptRectIntersectsPolygon(x: number, y: number, width: number, height: number,
        dx: number, dy: number, points: ReadonlyArray<{ x: number; y: number }>) {
        if (this.rectIntersectsPolygon(x, y, x + width, y + height, points)
            || this.rectIntersectsPolygon(x + dx, y + dy, x + width + dx, y + height + dy, points)) return true;
        for (let i = 0; i < points.length; i++) {
            const a = points[i], b = points[(i + 1) % points.length];
            if (this.segmentIntersectsSweptRect(a.x, a.y, b.x, b.y, x, y, width, height, dx, dy)) return true;
        }
        return false;
    }

    /** 扫过区域为凸多边形，沿 X、Y、移动法线三个方向裁剪线段；仅贴边不算碰撞。 */
    private segmentIntersectsSweptRect(ax: number, ay: number, bx: number, by: number,
        x: number, y: number, width: number, height: number, dx: number, dy: number) {
        let enter = 0, exit = 1;
        for (let axis = 0; axis < 3; axis++) {
            const nx = axis === 0 ? 1 : axis === 1 ? 0 : -dy;
            const ny = axis === 0 ? 0 : axis === 1 ? 1 : dx;
            if (!nx && !ny) continue;
            const base = nx * x + ny * y;
            const travel = nx * dx + ny * dy;
            const min = base + Math.min(0, nx * width) + Math.min(0, ny * height) + Math.min(0, travel);
            const max = base + Math.max(0, nx * width) + Math.max(0, ny * height) + Math.max(0, travel);
            const start = nx * ax + ny * ay;
            const delta = nx * (bx - ax) + ny * (by - ay);
            if (Math.abs(delta) < 0.000000000001) {
                if (start <= min || start >= max) return false;
            } else {
                const t1 = (min - start) / delta, t2 = (max - start) / delta;
                enter = Math.max(enter, Math.min(t1, t2));
                exit = Math.min(exit, Math.max(t1, t2));
            }
            if (enter >= exit) return false;
        }
        return enter < exit;
    }

    /** 在接触位置找朝向角色的障碍物边法线，随后将剩余位移投影到边的切线。 */
    private findSlideNormal(x: number, y: number, width: number, height: number,
        dx: number, dy: number, out: Vec3) {
        const centerX = x + width * 0.5, centerY = y + height * 0.5;
        let bestProgress = 0;
        for (const shape of this.moveCollisionCandidates) {
            if (x + width < shape.minX - 1 || x > shape.maxX + 1
                || y + height < shape.minY - 1 || y > shape.maxY + 1) continue;
            for (const edge of shape.edges) {
                if (dx * edge.nx + dy * edge.ny >= -0.0001) continue;
                const along = (centerX - edge.x) * edge.tx + (centerY - edge.y) * edge.ty;
                const tangentRadius = width * 0.5 * Math.abs(edge.tx) + height * 0.5 * Math.abs(edge.ty);
                if (along + tangentRadius < 0 || along - tangentRadius > edge.length) continue;
                const gap = (centerX - edge.x) * edge.nx + (centerY - edge.y) * edge.ny
                    - width * 0.5 * Math.abs(edge.nx) - height * 0.5 * Math.abs(edge.ny);
                if (gap < -0.01 || gap > 0.25) continue;
                const inward = dx * edge.nx + dy * edge.ny;
                const slideX = dx - inward * edge.nx, slideY = dy - inward * edge.ny;
                const maxProgress = slideX * slideX + slideY * slideY;
                if (maxProgress <= bestProgress) continue;
                const fraction = this.allowedMoveFraction(x, y, width, height, slideX, slideY);
                const progress = maxProgress * fraction * fraction;
                if (progress <= bestProgress) continue;
                bestProgress = progress;
                this.slideMoveFraction = fraction;
                out.set(edge.nx, edge.ny, 0);
            }
        }
        return bestProgress > 0;
    }

    private intersectsStaticShape(x: number, y: number, width: number, height: number,
        candidates: ReadonlyArray<StaticCollisionShape> = this.moveCollisionCandidates) {
        const right = x + width, top = y + height;
        for (const shape of candidates) {
            if (right <= shape.minX || x >= shape.maxX || top <= shape.minY || y >= shape.maxY) continue;
            if (!shape.points || this.rectIntersectsPolygon(x, y, right, top, shape.points)) return true;
        }
        return false;
    }

    /** 多边形边进入矩形内部，或矩形被多边形包含时即为重叠；支持凹多边形。 */
    private rectIntersectsPolygon(left: number, bottom: number, right: number, top: number,
        points: ReadonlyArray<{ x: number; y: number }>) {
        if (this.pointInPolygon((left + right) * 0.5, (bottom + top) * 0.5, points)) return true;
        for (let i = 0; i < points.length; i++) {
            const a = points[i], b = points[(i + 1) % points.length];
            if (this.segmentIntersectsSweptRect(a.x, a.y, b.x, b.y,
                left, bottom, right - left, top - bottom, 0, 0)) return true;
        }
        return false;
    }

    private pointInPolygon(x: number, y: number, points: ReadonlyArray<{ x: number; y: number }>) {
        let inside = false;
        for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
            const a = points[i], b = points[j];
            // 恰好贴在边上不算进入障碍物，否则沿斜边滑动会被起点误判为碰撞。
            const cross = (x - a.x) * (b.y - a.y) - (y - a.y) * (b.x - a.x);
            if (Math.abs(cross) < 0.000001 && x >= Math.min(a.x, b.x) - 0.000001
                && x <= Math.max(a.x, b.x) + 0.000001 && y >= Math.min(a.y, b.y) - 0.000001
                && y <= Math.max(a.y, b.y) + 0.000001) return false;
            if ((a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) inside = !inside;
        }
        return inside;
    }

    /**当前是否处于战斗状态。 */
    get isInCombat() {
        return this.battleState === roleBattleState.combat;
    }

    /**当前战斗状态。 */
    get currentBattleState() {
        return this.battleState;
    }

    /**进入或刷新战斗状态。 */
    refreshCombatState() {
        const isEnterCombat = this.battleState === roleBattleState.nonCombat;
        this.battleState = roleBattleState.combat;
        this.combatRemainTime = Math.max(0, playerCommonConfig.gunResetTime);
        if (isEnterCombat) this.currentWeaponComp?.stopResetRotationTween();
    }

    /**设置攻击键是否按住；松开后才开始退出战斗的倒计时。 */
    setAttackHeld(isHeld: boolean, canStartSniperCharge = true) {
        if (this.isAttackHeld === isHeld) return false;
        this.isAttackHeld = isHeld;
        const isFiredOnRelease = this.currentWeaponComp?.node.getComponent(sniperController)
            ?.setAttackHeld(isHeld && canStartSniperCharge, this.gameComp?.gameUINode) ?? false;
        if (isHeld) {
            this.refreshCombatState();
        } else if (this.battleState === roleBattleState.combat) {
            this.combatRemainTime = Math.max(0, playerCommonConfig.gunResetTime);
        }
        if (isFiredOnRelease) {
            this.interruptDrugUse();
            this.refreshCombatState();
        }
        return isFiredOnRelease;
    }

    protected update(dt: number): void {
        if (gm.isGamePause || this.hp <= 0) return;
        this.skillProgressElapsed += Math.max(0, dt);
        this.updateBattleState(dt);
        this.updateCommonSkill1(dt);
        this.updateSkillCooldown(dt);
        this.updateDrugUse(dt);
    }

    /** 以人物实际播放的移动动画为准。 */
    protected lateUpdate(dt: number): void {
        this.syncEffectFacing();
        const animation = this.roleAnim?.skeletonData ? this.roleAnim.getCurrent(0)?.animation?.name : '';
        const isMoveAnimation = animation === roleAnimName.move || animation === roleAnimName.run;
        this.setMoveSmokeVisible(isMoveAnimation && !gm.isGamePause && this.hp > 0 && !this.isPlayingDeath);
        if (this.isPlayer && playerMgr.playerComp === this
            && this.gameComp?.isValid && this.gameComp.node.activeInHierarchy) {
            const canWalk = !gm.isGamePause && this.hp > 0 && !this.isPlayingDeath;
            if (isMoveAnimation && canWalk) {
                const facingRight = this.roleAnim.node.scale.x < 0;
                audioMgr.playWalkEffect(facingRight ? audioPath.walkRight : audioPath.walkLeft);
            } else {
                audioMgr.stopWalkEffect();
            }
        }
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

    /**组件停用时终止通用技能1，避免加速状态遗留到下次启用。 */
    protected onDisable(): void {
        if (this.isPlayer && this.gameComp && playerMgr.playerComp === this) audioMgr.stopWalkEffect();
        this.setMoveSmokeVisible(false);
        this.finishCommonSkill1();
        this.clearDrugUse();
    }

    /**开始使用药品；大小药品共用同一个状态，期间不能再次使用。 */
    useDrug(useTime: number, healPercent: number, complete?: () => void) {
        if (this.isUsingDrug || this.hp <= 0) return false;

        this.isUsingDrug = true;
        this.drugDuration = Math.max(0, useTime);
        this.drugRemainTime = this.drugDuration;
        this.drugHealPercent = Math.max(0, healPercent);
        this.drugCompleteCallback = complete ?? null;
        if (this.isPlayer) audioMgr.playSceneLoop(this.node, audioPath.injectDrugs, false);
        this.refreshDrugRemainTime();
        if (this.drugDuration > 0) this.playDrugEffect(this.drugDuration);
        if (this.drugRemainTime <= 0) this.finishDrugUse();
        return true;
    }

    /**受到伤害或执行动作时中断打药，仅玩家显示中断提示。 */
    interruptDrugUse() {
        if (!this.isUsingDrug) return false;
        this.clearDrugUse();
        if (this.isPlayer) uiMgr.showTips('治疗被打断');
        return true;
    }

    /**当前是否处于打药状态。 */
    get usingDrug() {
        return this.isUsingDrug;
    }

    /**注射器仅实例化一次，播放时传入本次完整打药时长。 */
    private playDrugEffect(duration: number) {
        if (!this.topEffectNode?.isValid || !uiMgr.syringePrefab) return;
        if (!this.syringeComp?.isValid) {
            const effect = instantiate(uiMgr.syringePrefab);
            this.topEffectNode.addChild(effect);
            this.syringeComp = effect.getComponent(syringeController) ?? effect.addComponent(syringeController);
        }
        this.syncEffectFacing();
        this.syringeComp.play(duration);
    }

    /**特效以朝左为默认方向，统一镜像父节点，让子特效位置、旋转一起跟随人物。 */
    private syncEffectFacing(): void {
        if (!this.roleAnim?.node?.isValid) return;
        const direction = this.roleAnim.node.scale.x < 0 ? -1 : 1;
        for (const effectNode of [this.topEffectNode, this.centerEffectNode, this.bottomEffectNode]) {
            if (!effectNode?.isValid) continue;
            const scale = effectNode.scale;
            const scaleX = Math.abs(scale.x) * direction;
            if (scale.x !== scaleX) effectNode.setScale(scaleX, scale.y, scale.z);
        }
    }

    /**更新打药倒计时；游戏暂停时冻结。 */
    private updateDrugUse(dt: number) {
        if (!this.isUsingDrug || gm.isGamePause) return;
        this.drugRemainTime = Math.max(0, this.drugRemainTime - dt);
        this.refreshDrugRemainTime();
        if (this.drugRemainTime <= 0) this.finishDrugUse();
    }

    /**倒计时保留一位小数并显示在角色头顶。 */
    private refreshDrugRemainTime() {
        const remainTimeNode = this.remainTimeLab?.node;
        if (remainTimeNode) {
            remainTimeNode.active = this.isUsingDrug;
            if (this.isUsingDrug) this.remainTimeLab.string = this.drugRemainTime.toFixed(1);
        }
        const remainCircleNode = this.remainCircle;
        if (remainCircleNode) {
            remainCircleNode.active = this.isUsingDrug;
        }
        if (this.remainCircleFill) {
            this.remainCircleFill.fillRange = this.isUsingDrug && this.drugDuration > 0
                ? -Math.max(0, Math.min(1, 1 - this.drugRemainTime / this.drugDuration))
                : 0;
        }
    }

    /**完成使用：先清理状态，再回血和通知 UI 扣除库存。 */
    private finishDrugUse() {
        if (!this.isUsingDrug) return;
        const healAmount = this.maxHp * this.drugHealPercent;
        const complete = this.drugCompleteCallback;
        this.clearDrugUse();
        if (this.heal(healAmount) && this.isPlayer) audioMgr.playSceneEffect(audioPath.healSuccess);
        complete?.();
    }

    /**清理打药状态与头顶倒计时。 */
    private clearDrugUse() {
        if (this.isPlayer) audioMgr.stopSceneLoop(this.node);
        if (this.syringeComp?.isValid) this.syringeComp.hide();
        this.isUsingDrug = false;
        this.drugRemainTime = 0;
        this.drugDuration = 0;
        this.drugHealPercent = 0;
        this.drugCompleteCallback = null;
        const remainTimeNode = this.remainTimeLab?.node;
        if (remainTimeNode) remainTimeNode.active = false;
        if (this.remainCircleFill) this.remainCircleFill.fillRange = 0;
        if (this.remainCircle) this.remainCircle.active = false;
    }

    /**更新战斗状态；超时后将枪口复位。 */
    private updateBattleState(dt: number) {
        if (this.battleState !== roleBattleState.combat || this.isAttackHeld) return;
        this.combatRemainTime -= dt;
        if (this.combatRemainTime > 0) return;

        this.combatRemainTime = 0;
        this.battleState = roleBattleState.nonCombat;
        this.currentWeaponComp?.resetRotation();
    }

    /**更新通用技能1的持续时间。 */
    private updateCommonSkill1(dt: number) {
        if (!this.isUsingCommonSkill1) return;
        this.commonSkill1RemainTime -= dt;
        if (this.commonSkill1RemainTime <= 0) this.finishCommonSkill1();
    }

    /**更新两个技能的冷却状态。 */
    private updateSkillCooldown(dt: number) {
        this.skill1CooldownRemaining = Math.max(0, this.skill1CooldownRemaining - dt);
        this.skill2CooldownRemaining = Math.max(0, this.skill2CooldownRemaining - dt);
    }

    /**技能是否仍处于冷却中。 */
    protected isSkillCooling(skillIndex: 1 | 2) {
        return skillIndex === 1 ? this.skill1CooldownRemaining > 0 : this.skill2CooldownRemaining > 0;
    }

    /**成功使用技能后启动其冷却，并通知 UI 播放对应遮罩。 */
    protected startSkillCooldown(skillIndex: 1 | 2) {
        const cooldown = Math.max(0, skillIndex === 1 ? this.skill1Cooldown : this.skill2Cooldown);
        if (skillIndex === 1) {
            this.skill1CooldownRemaining = cooldown;
        } else {
            this.skill2CooldownRemaining = cooldown;
        }
        if (this.isPlayer) this.node.emit('skill-cooldown-start', skillIndex, cooldown);
    }

    private skillProgressElapsed = 0;
    private lastSkillProgressState: boolean | string = null;
    private lastSkillProgressRemaining = -1;
    private lastSkillProgressDuration = -1;

    /** UI 进度最多每秒 30 次；开始、结束、阶段切换及延时立即通知。 */
    protected emitSkillProgress(event: string, remaining: number, state: boolean | string, duration: number): void {
        if (!this.isPlayer) return;
        const changed = state !== this.lastSkillProgressState || duration !== this.lastSkillProgressDuration
            || remaining > this.lastSkillProgressRemaining || remaining === 0 && this.lastSkillProgressRemaining !== 0;
        if (!changed && (this.skillProgressElapsed < 1 / 30
            || remaining === this.lastSkillProgressRemaining)) return;
        this.skillProgressElapsed = 0;
        this.lastSkillProgressState = state;
        this.lastSkillProgressRemaining = remaining;
        this.lastSkillProgressDuration = duration;
        this.node.emit(event, remaining, state, duration);
    }

    /**结束通用技能1并恢复释放前的移速。 */
    private finishCommonSkill1() {
        if (!this.isUsingCommonSkill1) return;
        this.isUsingCommonSkill1 = false;
        this.commonSkill1RemainTime = 0;
        if (this.curRoleAnimName === roleAnimName.run) this.playRoleAnim(roleAnimName.move, true);
    }

    /**查找当前枪械自动攻击范围内最近的有效敌人 */
    findNearestEnemyInAttackRange() {
        if (!this.currentWeaponComp) return null;
        const rolePos = this.node.position;
        const rangeSquared = this.currentWeaponComp.attackRange ** 2;
        let nearestEnemy: EnemyTarget = null;
        let nearestDistanceSquared = rangeSquared;
        for (const enemy of enemyMgr.allEnemies) {
            if (!enemy || !enemy.node?.isValid || !enemy.node.activeInHierarchy || enemy.hp <= 0) continue;
            const offsetX = enemy.node.position.x - rolePos.x;
            const offsetY = enemy.node.position.y - rolePos.y;
            const distanceSquared = offsetX * offsetX + offsetY * offsetY;
            if (distanceSquared <= nearestDistanceSquared) {
                nearestEnemy = enemy;
                nearestDistanceSquared = distanceSquared;
            }
        }
        return nearestEnemy;
    }

    /** 初始化角色所属界面、身份数据和初始动画。 */
    init(comp: UIGame, id: number, skinId: number, nickname = '') {
        this.isPlayingDeath = false;
        this.hasLowHpVibrated = false;
        this.node.active = true;
        if (this.hpNode) this.hpNode.active = true;
        const hpBarPath = imgPath.hpBar + (this.isAI ? 2 : 1);
        ccTools.loadImg(this.hpBar, hpBarPath);
        ccTools.loadImg(this.baseHp, hpBarPath);
        if (this.defenseNode) this.defenseNode.active = true;
        if (this.roleNameLab) this.roleNameLab.node.active = true;
        const weaponRoot = this.node.getChildByName('weapons');
        if (weaponRoot) weaponRoot.active = true;
        this.gameComp = comp;
        this.roleId = id;
        this.skinId = skinId;
        this.roleData = roleConfig.getRoleDataById(this.roleId);
        // AI 固定使用 1 级角色配置，玩家使用存档等级。
        this.roleLevelData = roleLevelConfig.getRoleLevelData(this.roleId, this.isAI ? 1 : pData.getRoleLevel(this.roleId));
        if (!this.roleData) return;

        // 按角色表设置生命上限，入场时恢复满血；无效配置沿用默认上限。
        const configuredHp = this.roleData.hp;
        this.maxHp = Number.isFinite(configuredHp) && configuredHp > 0 ? configuredHp : 100;
        this.hp = this.maxHp;
        this.refreshHp(true);
        this.applyEquippedDefenseStats();
        this.originalMoveSpeed = configData.moveSpeed;
        this.applyEquippedWeaponStats(true);
        this.curRoleAnimName = '';
        this.playRoleAnim(roleAnimName.idle, true);
        this.refreshRoleSpine();
        this.initData();
        // Read role-specific cooldowns first: players start ready, AI waits for a full cooldown.
        this.skill1CooldownRemaining = this.isAI ? Math.max(0, this.skill1Cooldown) : 0;
        this.skill2CooldownRemaining = this.isAI ? Math.max(0, this.skill2Cooldown) : 0;
        if (this.roleNameLab) this.roleNameLab.string = this.isPlayer ? '' : nickname;
    }

    /**初始化通用技能数值，专属角色可重写。 */
    initData(){
        const duration = commonConfig.getValueNumber('skill1Duration');
        const speedScale = commonConfig.getValueNumber('skill1SpeedScale');
        const cooldown = commonConfig.getValueNumber('skill1Cooldown');
        this.skill1Duration = Number.isFinite(duration) ? Math.max(0, duration) : 5;
        this.skill1SpeedScale = Number.isFinite(speedScale) ? Math.max(0, speedScale) : 1.2;
        this.skill1Cooldown = Number.isFinite(cooldown) ? Math.max(0, cooldown) : 15;
    }

    /** 将游戏外装备栏前三项（主武器、副武器、近战武器）应用到对应武器节点。 */
    private applyEquippedWeaponStats(useDefaultPriority = false) {
        this.weaponNodes.forEach((node, slotIndex) => {
            if (!node) return;
            const weaponId = this.equipmentIds[slotIndex];
            if (!this.hasEquippedWeapon(slotIndex)) {
                node.active = false;
                return;
            }
            const weaponData = weaponsConfig.getDataByItemId(weaponId);
            if (!weaponData) {
                console.warn(`未找到装备栏第 ${slotIndex + 1} 格的武器配置，id: ${weaponId}`);
                return;
            }

            const weapon = this.assignWeaponController(node, weaponData.type);
            if (!weapon) return;
            weapon.applyStats(weaponData);
            weapon.initWeaponSpine(weaponData.itemId);
            if (this.isAI) {
                weapon.attack *= this.aiDamageRatio;
                if (!(weapon instanceof knifeController)) weapon.attackInterval *= this.aiAttackIntervalRatio;
            }
            weapon.targetPlayer = this.isAI;
            weapon.damageSource = this;
        });

        // 配置表可能在角色创建后才加载；重新缓存以保证切换武器时拿到新挂载的组件。
        this.weaponComps = this.weaponNodes.map((node, slotIndex) => {
            if (!this.hasEquippedWeapon(slotIndex)) return null;
            return node?.getComponent(weaponsController) ?? null;
        });
        const activeSlotIndex = this.weaponNodes.findIndex((node, slotIndex) => {
            return node?.active && !!this.weaponComps[slotIndex];
        });
        // 入场按主武器、副武器、近战武器的顺序选择；后续刷新配置保留当前槽位。
        const defaultSlotIndex = !useDefaultPriority && activeSlotIndex >= 0
            ? activeSlotIndex
            : this.weaponComps.findIndex((weapon) => !!weapon);
        if (defaultSlotIndex >= 0) {
            this.equipWeapon(defaultSlotIndex);
        } else {
            this.weaponNodes.forEach((node) => {
                if (node) node.active = false;
            });
            this.currentWeaponComp = null;
            this.gunComp = null;
            this.updateWeaponViewScale();
        }
    }

    /** 累加头盔和护甲提供的护甲值与免伤百分比。 */
    private applyEquippedDefenseStats() {
        let totalDefenseValue = 0;
        let totalDamageImmunity = 0;
        for (const slotIndex of [3, 4]) {
            const equipmentData = equipmentConfig.getDataByItemId(this.equipmentIds[slotIndex]);
            const defenseValue = Number(equipmentData?.defenseValue);
            const damageImmunity = Number(equipmentData?.damageImmunity);
            if (Number.isFinite(defenseValue) && defenseValue > 0) {
                totalDefenseValue += defenseValue;
            }
            if (Number.isFinite(damageImmunity) && damageImmunity > 0) {
                totalDamageImmunity += damageImmunity;
            }
        }

        this.maxDefenseValue = totalDefenseValue;
        this.defenseValue = this.maxDefenseValue;
        this.damageImmunity = Math.min(100, totalDamageImmunity);
        this.refreshDefense(true);
    }

    /**
     * 按 weapons 表的类型给武器节点挂载控制脚本：0 为刀、4 为霰弹枪、5 为狙击枪，其余为普通枪械。
     * 武器外观在应用配置时根据 itemId 加载 Spine 资源。
     * 切换装备数据时统一移除旧的武器基类组件，避免同一节点同时存在多个武器控制器。
     */
    private assignWeaponController(node: Node, weaponType: number) {
        const oldWeapon = node.getComponent(weaponsController);
        if (oldWeapon) node.removeComponent(oldWeapon);

        if (weaponType === 0) return node.addComponent(knifeController);
        if (weaponType === 4) return node.addComponent(shotgunController);
        if (weaponType === 5) return node.addComponent(sniperController);
        if (weaponType === 7) return node.addComponent(grenadeController);
        return node.addComponent(gunController);
    }

    /** 当前武器为狙击枪时扩大视野；切换为其他武器后恢复默认视野。 */
    private updateWeaponViewScale() {
        if (!this.isPlayer) return;
        const sniper = this.currentWeaponComp?.node.getComponent(sniperController);
        this.gameComp?.setGameViewScale(sniper?.viewScale ?? 1);
    }

    /** 装备相关表异步加载完成后，为已创建的角色补充装备数值。 */
    private onTableLoad(tableName: string) {
        if (tableName === 'weapons') this.applyEquippedWeaponStats();
        if (tableName === 'equipment') {
            this.applyEquippedDefenseStats();
            this.refreshEquipmentDisplay();
        }
        if (tableName === 'roleLevel' && this.roleData) {
            this.roleLevelData = roleLevelConfig.getRoleLevelData(this.roleId, this.isAI ? 1 : pData.getRoleLevel(this.roleId));
            this.initData();
        }
    }

    /** 同一角色复用外观和进行中的请求，只有角色改变或加载失败才重新加载。 */
    refreshRoleSpine(): Promise<void> {
        if (!this.roleAnim) return Promise.resolve();
        const roleId = this.roleId;
        if (this.appearanceLoad?.roleId === roleId) return this.appearanceLoad.promise;
        if (!this.appearanceLoad && this.loadedAppearanceRoleId === roleId) return Promise.resolve();
        this.loadedAppearanceRoleId = null;
        this.setAppearanceVisible(false);
        const promise = this.loadRoleAppearance(roleId).then(() => {
            if (this.appearanceLoad?.promise === promise) this.appearanceLoad = null;
        }, (error) => {
            if (this.appearanceLoad?.promise === promise) this.appearanceLoad = null;
            throw error;
        });
        this.appearanceLoad = { roleId, promise };
        return promise;
    }

    /** Spine 和各武器槽的左右手作为同一套角色外观刷新。 */
    private async loadRoleAppearance(roleId: number): Promise<void> {
        const [loaded] = await Promise.all([
            ccTools.loadSpine(this.roleAnim, spinePath.role + getRoleResourceId(roleId)),
            ...this.weaponNodes.map((node) => Promise.all([
                ccTools.loadImg(node?.getChildByPath('left/img')?.getComponent(Sprite), imgPath.roleLeftHand + getRoleResourceId(roleId)),
                ccTools.loadImg(node?.getChildByPath('right/img')?.getComponent(Sprite), imgPath.roleRightHand + getRoleResourceId(roleId)),
            ])),
        ]);
        if (!loaded || !this.isValid || this.appearanceLoad?.roleId !== roleId) return;
        this.loadedAppearanceRoleId = roleId;
        this.weaponComps.forEach((weapon) => weapon?.bindToRole(this.roleAnim));
        const animation = this.isPlayingDeath ? roleAnimName.die : (this.curRoleAnimName || roleAnimName.idle);
        this.curRoleAnimName = '';
        this.currentWeaponComp?.bindToRole(this.roleAnim);
        this.currentWeaponComp?.resetRotation(true);
        this.setAppearanceVisible(true);
        if (this.isPlayingDeath) {
            this.roleAnim.setAnimation(0, roleAnimName.die, false);
            return;
        }
        this.playRoleAnim(animation, true);
        this.currentWeaponComp?.playIdleAnim();
    }

    /** 加载期间隐藏整个角色显示，避免默认骨骼和手部图片提前出现。 */
    private setAppearanceVisible(visible: boolean): void {
        if (!this.appearanceOpacity) {
            this.appearanceOpacity = this.getComponent(UIOpacity) ?? this.addComponent(UIOpacity);
            this.visibleAppearanceOpacity = this.appearanceOpacity.opacity;
        }
        this.appearanceOpacity.opacity = visible ? this.visibleAppearanceOpacity : 0;
    }

    /**角色朝向仍从角色控制器入口调用，具体人物与枪械翻转由枪械控制器处理。 */
    setFacingByHorizontal(directionX: number) {
        this.currentWeaponComp?.setFacingByHorizontal(directionX);
    }

    /** 将瞄准请求转交给当前装备的枪械。 */
    aimGunAt(target: Node) {
        return this.currentWeaponComp?.aimAt(target) ?? false;
    }

    /** 将手动瞄准方向转交给当前装备的武器。 */
    aimGunInDirection(direction: Vec3) {
        return this.currentWeaponComp?.aimInDirection(direction) ?? false;
    }

    /** 清除枪械锁定目标。 */
    clearGunAimTarget() {
        this.currentWeaponComp?.clearAimTarget();
    }

    /** AI 专属脚本重写：解除对玩家的追击和武器锁定。 */
    clearPlayerLock(): void {}

    /** AI 专属脚本重写：受击时直接建立玩家追击。 */
    lockPlayer(): void {}

    /** 由当前枪械从游戏 UI 节点中生成子弹。 */
    fireBullet(deltaTime = 0, fireSniperOnChargeComplete = true) {
        const isFired = this.gunComp?.fireBullet(
            this.gameComp?.gameUINode,
            deltaTime,
            fireSniperOnChargeComplete,
        ) ?? false;
        if (isFired) this.refreshCombatState();
        return isFired;
    }

    /** 当前武器执行一次攻击：刀使用扇形近战攻击，枪械发射子弹。 */
    attack(deltaTime = 0, fireSniperOnChargeComplete = true) {
        if (gm.isGamePause) return false;
        const knife = this.currentWeaponComp?.node.getComponent(knifeController);
        const isAttacked = knife?.attackInFacingDirection()
            ?? this.fireBullet(deltaTime, fireSniperOnChargeComplete);
        if (isAttacked) {
            this.interruptDrugUse();
            if (knife) this.refreshCombatState();
        }
        return isAttacked;
    }

    /**受到伤害时先扣护甲再扣生命；source 为攻击者，isReflected 用于阻止反伤循环。 */
    takeDamage(damage: number, source?: EnemyTarget, isReflected = false) {
        if (!Number.isFinite(damage) || damage <= 0 || this.hp <= 0) return false;
        const playerHidden = this.isAI && smokeMgr.isPlayerHidden;
        const damageAfterImmunity = Math.max(0, this.reduceIncomingDamage(
            damage * this.damageTakenScale * (1 - this.damageImmunity / 100)));
        const defenseDamage = Math.min(this.defenseValue, damageAfterImmunity);
        this.defenseValue -= defenseDamage;

        const hpDamage = Math.min(this.hp, damageAfterImmunity - defenseDamage);
        this.hp -= hpDamage;

        if (this.isPlayer && this.gameComp && hpDamage > 0 && this.hp > 0
            && this.hpPercent < 0.3 && !this.hasLowHpVibrated) {
            this.hasLowHpVibrated = true;
            ccTools.vibrate(0);
        }

        if (defenseDamage > 0) this.refreshDefense();
        if (hpDamage > 0) this.refreshHp();
        const actualDamage = defenseDamage + hpDamage;
        if (this.hp > 0 && actualDamage > 0 && playerHidden) this.lockPlayer();
        if (actualDamage > 0) this.interruptDrugUse();
        this.gameComp?.showDamageFloat(this.node, actualDamage);
        if (this.hp <= 0) {
            if (this.isAI) this.gameComp?.recordRankDefeat('ai');
            if (this.isPlayer && this.gameComp) this.gameComp.onPlayerDead();
            else this.playDeath();
        }
        return true;
    }

    /**百分比减伤结算后、扣除护甲和生命前，由专属角色处理固定减伤。 */
    protected reduceIncomingDamage(damage: number): number { return damage; }

    protected restoreDefense(amount: number): boolean {
        if (!Number.isFinite(amount) || amount <= 0 || this.hp <= 0
            || this.maxDefenseValue <= 0 || this.defenseValue >= this.maxDefenseValue) return false;
        this.defenseValue = Math.min(this.maxDefenseValue, this.defenseValue + amount);
        this.refreshDefense();
        return true;
    }

    /**刷新护甲条；扣除护甲时护甲虚影会延迟追赶。 */
    private refreshDefense(isImmediate = false) {
        if (!this.defenseBar || !this.baseDefense) return;

        const defensePercent = this.maxDefenseValue > 0
            ? Math.max(0, Math.min(1, this.defenseValue / this.maxDefenseValue))
            : 0;
        const isDefenseReduced = defensePercent < this.defenseBar.fillRange;
        this.defenseBar.fillRange = defensePercent;
        Tween.stopAllByTarget(this.baseDefense);

        if (isImmediate || !isDefenseReduced) {
            this.baseDefense.fillRange = defensePercent;
            return;
        }

        tween(this.baseDefense)
            .to(this.defenseShadowDuration, { fillRange: defensePercent }, { easing: 'linear' })
            .start();
    }

    /**恢复生命值，恢复量不会使当前生命超过上限。 */
    heal(healAmount: number) {
        if (!Number.isFinite(healAmount) || healAmount <= 0 || this.hp <= 0 || this.hp >= this.maxHp) return false;
        const enhancedHeal = healAmount * this.healingEffectScale;
        const actualHeal = Math.min(enhancedHeal, this.maxHp - this.hp);
        this.hp += actualHeal;
        this.refreshHp();
        if (this.isPlayer) this.gameComp?.showHealFloat(this.node, actualHeal);
        return true;
    }

    /**当前生命值百分比。 */
    get hpPercent() {
        return this.maxHp > 0 ? this.hp / this.maxHp : 0;
    }

    /**刷新血条；扣血时血量虚影会延迟追赶。 */
    refreshHp(isImmediate = false) {
        if (!this.hpBar || !this.baseHp) return;

        const hpPercent = Math.max(0, Math.min(1, this.hpPercent));
        const isHpReduced = hpPercent < this.hpBar.fillRange;
        this.hpBar.fillRange = hpPercent;
        Tween.stopAllByTarget(this.baseHp);

        if (isImmediate || !isHpReduced) {
            this.baseHp.fillRange = hpPercent;
            return;
        }

        tween(this.baseHp)
            .to(this.hpShadowDuration, { fillRange: hpPercent }, { easing: 'linear' })
            .start();
    }

    /** 播放角色本体 Spine 动画。 */
    playRoleAnim(animName: string, loop = true) {
        if (this.isPlayingDeath) return;
        if (animName === roleAnimName.move && this.isUsingCommonSkill1) animName = roleAnimName.run;
        if (!this.roleAnim || !this.roleAnim.skeletonData || this.curRoleAnimName === animName) return;
        this.curRoleAnimName = animName;
        this.roleAnim.setAnimation(0, animName, loop);
    }

    playDeath(onComplete?: () => void) {
        if (this.isPlayingDeath) return;
        this.isPlayingDeath = true;
        if (this.isPlayer && this.gameComp) ccTools.vibrate(2);
        if (this.isAI) audioMgr.playSceneEffect(audioPath.death);
        if (this.isPlayer && this.gameComp && playerMgr.playerComp === this) audioMgr.stopWalkEffect();
        this.setMoveSmokeVisible(false);
        if (this.isAI) this.gameComp?.spawnDeathBox('ai', this.node.worldPosition);
        this.finishCommonSkill1();
        this.interruptDrugUse();
        const weaponRoot = this.node.getChildByName('weapons');
        if (weaponRoot) weaponRoot.active = false;
        if (this.hpNode) this.hpNode.active = false;
        if (this.defenseNode) this.defenseNode.active = false;
        if (this.roleNameLab) this.roleNameLab.node.active = false;
        const finish = () => {
            if (!this.isValid || !this.isPlayingDeath) return;
            this.node.active = false;
            onComplete?.();
        };
        if (!this.roleAnim?.skeletonData || !this.roleAnim.findAnimation(roleAnimName.die)) {
            finish();
            return;
        }
        this.curRoleAnimName = roleAnimName.die;
        this.roleAnim.timeScale = 1;
        const entry = this.roleAnim.setAnimation(0, roleAnimName.die, false);
        this.roleAnim.setTrackCompleteListener(entry, finish);
    }

    /**
     * 使用通用技能1：在配置的持续时间内提高移速。
     * 有专属技能逻辑的角色（如 role0）可重写此方法。
     */
    useSkill1() {
        if (this.isUsingCommonSkill1 || this.skill1Duration <= 0 || this.isSkillCooling(1)) return false;

        this.isUsingCommonSkill1 = true;
        this.commonSkill1RemainTime = this.skill1Duration;
        if (this.curRoleAnimName === roleAnimName.move) this.playRoleAnim(roleAnimName.move, true);
        this.startSkillCooldown(1);
        return true;
    }

    /**技能是否正在锁定移动方向。 */
    get isMoveDirectionLocked() { return false; }

    /** 使用技能2 */
    useSkill2() {
        if (this.isSkillCooling(2)) return false;
        // 技能效果尚未实现，当前先完成使用与冷却流程。
        this.startSkillCooldown(2);
        return true;
    }
}
