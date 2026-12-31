import { _decorator } from 'cc';
import { role7 } from './role7';
import { AIPatrol } from './aiPatrol';
import type { UIGame } from '../../UIPage/UIGame';
const { ccclass } = _decorator;

@ccclass('aiRole7')
export class aiRole7 extends role7 {
    private patrol = new AIPatrol();

    get isAI(): boolean { return true; }

    useSkill2(): boolean {
        return false;
    }

    init(comp: UIGame, id: number, skinId: number, nickname = '') {
        super.init(comp, id, skinId, nickname);
        this.patrol.reset();
    }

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
