import { _decorator, Component, Sprite, UITransform } from 'cc';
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
            for (const name of ['skillRange_0', 'skillRange_1']) {
                const node = this.node.getChildByName(name);
                const sprite = node?.getComponent(Sprite);
                if (sprite) sprite.sizeMode = Sprite.SizeMode.CUSTOM;
                node?.getComponent(UITransform)?.setContentSize(transform.width, transform.height);
            }
        }
        this.setForbidden(false);
    }

    /** true 显示禁止样式，false 显示默认样式。 */
    setForbidden(isForbidden: boolean): void {
        const normal = this.node.getChildByName('skillRange_0');
        const forbidden = this.node.getChildByName('skillRange_1');
        if (normal) normal.active = !isForbidden;
        if (forbidden) forbidden.active = isForbidden;
    }
}
