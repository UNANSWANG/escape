import { _decorator, Component, UITransform } from 'cc';
import { gm } from '../manager/gm';
import { playerMgr } from '../manager/playerManager';
import { enemyMgr } from '../manager/enemyManager';
import { smokeMgr } from '../manager/smokeManager';
const { ccclass } = _decorator;

/** 每团烟雾仅在玩家首次进入时清除一次小兵和 AI 的锁定。 */
@ccclass('fogController')
export class fogController extends Component {
    private remaining = 0;
    private used = false;
    private area: UITransform = null;
    private readonly checkPlayer = () => this.checkPlayerInside();

    init(duration: number): void {
        this.remaining = duration;
        this.used = false;
        this.area = this.node.getChildByName('area')?.getComponent(UITransform) ?? null;
        smokeMgr.areas.add(this.checkPlayer);
        smokeMgr.invalidate();
        // 烟雾生成时玩家已在范围内，也视为首次进入。
        void smokeMgr.isPlayerHidden;
    }

    protected update(dt: number): void {
        if (gm.isGamePause || dt <= 0) return;
        this.remaining = Math.max(0, this.remaining - dt);
        if (this.remaining <= 0) {
            smokeMgr.areas.delete(this.checkPlayer);
            smokeMgr.invalidate();
            this.node.destroy();
            return;
        }
        void smokeMgr.isPlayerHidden;
    }

    protected onDisable(): void {
        smokeMgr.areas.delete(this.checkPlayer);
        smokeMgr.invalidate();
    }

    private checkPlayerInside(): boolean {
        if (this.remaining <= 0 || !this.node?.activeInHierarchy || !this.area?.isValid) return false;
        const player = playerMgr.playerComp;
        if (!player?.node?.activeInHierarchy || player.hp <= 0 || !player.hitArea?.isValid) return false;
        if (!this.area.getBoundingBoxToWorld().intersects(player.hitArea.getBoundingBoxToWorld())) return false;
        if (this.used) return true;
        this.used = true;
        // Boss 不在这两个名单内，不会清除其追击。
        for (const soldier of enemyMgr.soldiersArr) {
            if (soldier?.node?.activeInHierarchy && soldier.hp > 0) soldier.clearPlayerLock();
        }
        for (const ai of enemyMgr.aiRoles) {
            if (ai?.node?.activeInHierarchy && ai.hp > 0) ai.clearPlayerLock();
        }
        return true;
    }
}
