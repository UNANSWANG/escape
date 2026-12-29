import { _decorator, instantiate, Label, Layout, Node, Prefab, ScrollView } from 'cc';
import { UIBase } from './UIBase';
import { UIPath } from '../manager/pathConfig';
import { uiMgr } from '../manager/UIManager';
import { zoomButton } from '../extention/zoomButton';
import { ccTools } from '../extention/generalTools';
import { taskConfig } from '../json/jsonTask';
import { taskTypeConfig } from '../json/jsonTaskType';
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

    /**初始化每日任务列表 */
    initData() {
        const content = this.scrol.content;
        if (!content) return;

        const dailyTasks = taskConfig.getAllData().filter(task => task.type === 0);
        ccTools.destroyAllChild(content);
        dailyTasks.forEach(task => {
            const item = instantiate(this.taskItem);
            const descLab = item.getChildByName('descLab')?.getComponent(Label);
            if (descLab) {
                const desc = taskTypeConfig.getDataByType(task.taskType)?.desc ?? '';
                descLab.string = ccTools.formatPlaceholders(desc, task.value);
            }
            content.addChild(item);
        });
        content.getComponent(Layout)?.updateLayout();
        this.scrol.scrollToTop(0);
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


