import { _decorator, Color, Component, Graphics, Sprite, UITransform } from 'cc';
const { ccclass } = _decorator;

@ccclass('skillRangeLineController')
export class skillRangeLineController extends Component {
    /** 圆形描边宽度。 */
    lineWidth = 2;

    /** 同步范围背景和描边颜色，仅在颜色变化时重绘。 */
    setColor(color: Color): void {
        const sprite = this.getComponent(Sprite);
        const graphics = this.node.getChildByName('line')?.getComponent(Graphics);
        if (sprite && !sprite.color.equals(color)) sprite.color = color.clone();
        if (graphics && !graphics.strokeColor.equals(color)) this.init(color);
    }

    /** 设置节点尺寸后调用一次，按节点大小绘制圆形描边，默认线宽为 2。 */
    init(color: Color): void {
        const transform = this.getComponent(UITransform);
        const lineNode = this.node.getChildByName('line');
        const graphics = lineNode?.getComponent(Graphics);
        if (!transform || !graphics) return;

        graphics.clear();
        const width = Number.isFinite(this.lineWidth) ? Math.max(0, this.lineWidth) : 2;
        const diameter = Math.min(transform.width, transform.height);
        lineNode.getComponent(UITransform)?.setContentSize(transform.width, transform.height);
        // 根据根节点锚点定位圆心，描边收在节点范围内。
        lineNode.setPosition((0.5 - transform.anchorX) * transform.width,
            (0.5 - transform.anchorY) * transform.height, 0);
        graphics.lineWidth = width;
        graphics.strokeColor = color.clone();
        if (width <= 0 || diameter <= width) return;
        graphics.circle(0, 0, (diameter - width) / 2);
        graphics.stroke();
    }
}


