import { _decorator, Component, Node, Animation, ScrollView, Prefab, Label} from 'cc';
import { UIBase } from './UIBase';
import { UIPath } from '../manager/pathConfig';
import { uiMgr } from '../manager/UIManager';
import { zoomButton } from '../extention/zoomButton';
const { ccclass, property } = _decorator;


@ccclass('UIGift')
export class UIGift extends UIBase {
    @property(Node)
    closeBtn: Node;

    @property(Label)
    nameLab: Label;

    @property(Label)
    timeLab: Label;

    @property(ScrollView)
    tabScrol: ScrollView;

    @property(Node)
    rewardList: Node;

    @property(Prefab)
    tabItem: Prefab;

    @property(Node)
    getBtn: Node;


    protected onLoad(): void {
        this.bindBtn();
    }

    onUI_Open() {
        let anim = this.getComponent(Animation);
        anim.play();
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
        uiMgr.closePage(UIPath.UIGift);
    }
}


