import { _decorator, Component, Node, Prefab, ScrollView } from 'cc';
import { UIBase } from './UIBase';
import { UIPath } from '../manager/pathConfig';
import { uiMgr } from '../manager/UIManager';
import { zoomButton } from '../extention/zoomButton';
const { ccclass, property } = _decorator;


@ccclass('UITask')
export class UITask extends UIBase {
    @property(Node)
    closeBtn: Node;

    @property(Prefab)
    taskRewardItem: Prefab;

    @property(Prefab)
    taskItem: Prefab;

    @property(Node)
    listNode: Node;

    @property(ScrollView)
    scrol: ScrollView;


    onLoad() {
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
        uiMgr.closePage(UIPath.UITask);
    }
}


