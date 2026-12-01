import { _decorator, Node, Label, Color, Layout, UITransform } from 'cc';
import { UIBase } from './UIBase';
import { UIPath } from '../manager/pathConfig';
import { uiMgr } from '../manager/UIManager';
import { zoomButton } from '../extention/zoomButton';
const { ccclass, property } = _decorator;

@ccclass('UISafeBox')
export class UISafeBox extends UIBase {
    @property(Node)
    closeBtn: Node;

    @property(Node)
    sureBtn: Node;

    @property(Node)
    passwordOrbitList: Node;

    @property(Node)
    selectBox: Node;

    /**密码颜色数组 （正常、选中、错误颜色）*/
    private passwordColorList = ["#5d6772","#21ffaa","#FC3434"];
    /**密码扩展字符数组 */
    private passwordExtendList = [')','?','@','%','￥','#','=','*','+','&','~'];
    /**倍率区间 */
    private speedInterval = [0.8,1.2];
    private scrollSpeed = 200;
    private orbitScrollData: { nodes: Node[]; speed: number; bottom: number; height: number }[] = [];
    /**错误等待时间 */
    private errorWaitTime = 1;

    /** 每列的六个候选密码，供后续任务使用。 */
    private passwordList: string[][] = [];
    /** 每列正确密码在候选数组中的索引。 */
    private correctPasswordIndexList: number[] = [];

    protected onLoad(): void {
        this.bindBtn();
    }

    onUI_Open() {
        this.initData();
    }

    initData() {
        this.passwordList = [];
        this.correctPasswordIndexList = [];
        this.orbitScrollData = [];
        for (const orbit of this.passwordOrbitList.children) {
            const pool = Array.from({ length: 10 + 26 + this.passwordExtendList.length }, (_, index) => index);
            const passwords: string[] = [];
            for (let i = 0; i < orbit.children.length; i++) {
                const poolIndex = Math.floor(Math.random() * pool.length);
                const characterIndex = pool.splice(poolIndex, 1)[0];
                let password: string;
                if (characterIndex < 10) {
                    password = String(characterIndex);
                } else if (characterIndex < 36) {
                    const letter = String.fromCharCode(97 + characterIndex - 10);
                    password = Math.random() < 0.5 ? letter.toUpperCase() : letter;
                } else {
                    password = this.passwordExtendList[characterIndex - 36];
                }
                passwords.push(password);
            }
            const correctIndex = Math.floor(Math.random() * passwords.length);
            this.passwordList.push(passwords);
            this.correctPasswordIndexList.push(correctIndex);
            orbit.children.forEach((passwordNode, index) => {
                const label = passwordNode.getComponentInChildren(Label);
                if (!label) return;
                label.string = passwords[index];
                label.color = new Color(this.passwordColorList[index === correctIndex ? 1 : 0]);
            });
        }
        this.initOrbitScroll();
    }

    private initOrbitScroll() {
        for (const orbit of this.passwordOrbitList.children) {
            const layout = orbit.getComponent(Layout);
            if (layout) {
                layout.enabled = true;
                layout.updateLayout();
                layout.enabled = false;
            }
            const nodes = orbit.children.slice();
            if (nodes.length === 0) continue;
            const spacing = layout?.spacingY ?? 0;
            const height = nodes.reduce((total, node) => total + node.getComponent(UITransform).height + spacing, 0);
            if (height <= 0) continue;
            const bottom = Math.min(...nodes.map(node => node.position.y - node.getComponent(UITransform).height / 2)) - spacing / 2;
            const multiplier = this.speedInterval[0] + Math.random() * (this.speedInterval[1] - this.speedInterval[0]);
            this.orbitScrollData.push({ nodes, speed: this.scrollSpeed * multiplier, bottom, height });
        }
    }

    protected update(deltaTime: number) {
        for (const orbit of this.orbitScrollData) {
            const distance = orbit.speed * deltaTime;
            for (const node of orbit.nodes) {
                const position = node.position;
                const offset = position.y - distance - orbit.bottom;
                const wrappedOffset = ((offset % orbit.height) + orbit.height) % orbit.height;
                node.setPosition(position.x, orbit.bottom + wrappedOffset, position.z);
            }
        }
    }

    onUI_Close() {
        this.orbitScrollData = [];
    }

    bindBtn() {
        this.closeBtn.addComponent(zoomButton).onClick = this.clickCloseBtn.bind(this);
    }

    ///
    ///点击事件
    ///

    /**点击关闭 */
    clickCloseBtn() {
        this.onClose();
    }

    onClose() {
        uiMgr.closePage(UIPath.UISafeBox);
    }
}


