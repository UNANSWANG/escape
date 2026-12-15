import { _decorator } from 'cc';
import { role6 } from './role6';
import { AIPatrol } from './aiPatrol';
import type { UIGame } from '../../UIPage/UIGame';
const { ccclass } = _decorator;

@ccclass('aiRole6')
export class aiRole6 extends role6 {
    /**共用 AI 巡逻、追击、攻击和主动技能释放逻辑。 */
    private patrol = new AIPatrol();

    get isAI(): boolean { return true; }

    init(comp: UIGame, id: number, skinId: number, nickname = '') {
        super.init(comp, id, skinId, nickname);
        this.patrol.reset();
    }

    /**清除玩家追击，恢复巡逻。 */
    clearPlayerLock(): void {
        this.patrol.clearPlayerLock(this);
    }

    lockPlayer(): void {
        this.patrol.lockPlayer();
    }

    protected update(dt: number): void {
        super.update(dt);
        this.patrol.update(this, dt);
    }
}
