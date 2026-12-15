import { _decorator } from 'cc';
import { role5 } from './role5';
import { AIPatrol } from './aiPatrol';
import type { UIGame } from '../../UIPage/UIGame';
const { ccclass } = _decorator;

@ccclass('aiRole5')
export class aiRole5 extends role5 {
    private patrol = new AIPatrol();

    get isAI(): boolean { return true; }

    init(comp: UIGame, id: number, skinId: number, nickname = '') {
        super.init(comp, id, skinId, nickname);
        this.patrol.reset();
    }

    /**清除当前玩家追击并恢复巡逻。 */
    clearPlayerLock(): void {
        this.patrol.clearPlayerLock(this);
    }

    /**受击后建立玩家追击。 */
    lockPlayer(): void {
        this.patrol.lockPlayer();
    }

    protected update(dt: number): void {
        super.update(dt);
        this.patrol.update(this, dt);
    }
}
