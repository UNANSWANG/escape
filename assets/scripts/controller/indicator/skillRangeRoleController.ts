import { _decorator, Component, UITransform } from 'cc';
import { ccTools } from '../../extention/generalTools';
const { ccclass } = _decorator;

@ccclass('skillRangeRoleController')
export class skillRangeRoleController extends Component {
    protected onEnable(): void {
        this.setForbidden(false);
    }

    /** 按传入半径设置范围和两种状态图片的大小，并恢复默认样式。 */
    init(radius: number): void {
        const transform = this.getComponent(UITransform);
        if (transform) {
            const diameter = Number.isFinite(radius) ? Math.max(0, radius) * 2 : 0;
            transform.setContentSize(diameter, diameter);
            for (const child of this.node.children) {
                child.getComponent(UITransform)?.setContentSize(diameter, diameter);
            }
        }
        this.setForbidden(false);
    }

    /** true 显示禁止样式，false 显示默认样式。 */
    setForbidden(isForbidden: boolean): void {
        ccTools.showChildByIdx(this.node, isForbidden ? 1 : 0);
    }
}
