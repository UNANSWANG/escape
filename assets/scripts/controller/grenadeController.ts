import { _decorator } from 'cc';
import { gunController } from './gunController';
import { WeaponStats } from './weaponsController';
const { ccclass } = _decorator;

@ccclass('grenadeController')
export class grenadeController extends gunController {
    applyStats(stats: WeaponStats) {
        super.applyStats(stats);
        this.explodeRange = Number.isFinite(stats.explodeRange) ? Math.max(0, stats.explodeRange) : 0;
    }
}
