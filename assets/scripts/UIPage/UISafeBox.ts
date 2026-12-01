import { _decorator, Component, Node, Animation} from 'cc';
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

    /**密码颜色数组 */
    private passwordColorList = ["#5d6772","#21ffaa","#FC3434"];
    /**密码扩展字符数组 */
    private passwordExtendList = [')','?','@','%','￥','#','=','*','+/','&','~'];

    protected onLoad(): void {
        this.bindBtn();
    }

    onUI_Open() {
        this.initData();
    }

    initData() {
        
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


