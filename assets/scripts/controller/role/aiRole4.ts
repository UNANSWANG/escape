import { _decorator } from 'cc';
import { role4 } from './role4';
import { AIPatrol } from './aiPatrol';
import type { UIGame } from '../../UIPage/UIGame';
const { ccclass } = _decorator;

@ccclass('aiRole4')
export class aiRole4 extends role4 {
    private patrol = new AIPatrol();

    get isAI(): boolean { return true; }

    init(comp: UIGame, id: number, skinId: number, nickname = '') {
        super.init(comp, id, skinId, nickname);
        this.patrol.reset();
    }

    /** Clear the current player lock and resume patrol. */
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
