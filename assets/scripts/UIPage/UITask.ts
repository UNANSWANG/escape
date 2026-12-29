import { _decorator, EventTouch, instantiate, Label, Layout, Node, Prefab, ScrollView, Sprite, UITransform } from 'cc';
import { UIBase } from './UIBase';
import { UIPath } from '../manager/pathConfig';
import { uiMgr } from '../manager/UIManager';
import { zoomButton } from '../extention/zoomButton';
import { ccTools } from '../extention/generalTools';
import { taskConfig } from '../json/jsonTask';
import { taskTypeConfig } from '../json/jsonTaskType';
import { taskTargetConfig } from '../json/jsonTaskTarget';
import { rewardItem } from '../controller/rewardItem';
const { ccclass, property } = _decorator;


@ccclass('UITask')
export class UITask extends UIBase {
    @property(Node)
    closeBtn: Node;

    @property(Prefab)
    taskRewardItem: Prefab;

    @property(Prefab)
    rewardItem: Prefab;

    @property(Prefab)
    taskItem: Prefab;

    @property(Node)
    listNode: Node;

    @property(Node)
    rewardNode: Node;

    @property(Sprite)
    targetBar: Sprite;

    @property(ScrollView)
    scrol: ScrollView;

    private isTaskTargetsInitialized = false;

    onLoad() {
        this.bindBtn();
        this.node.on(Node.EventType.TOUCH_START, this.onPageTouchStart, this, true);
    }

    onDestroy() {
        this.node.off(Node.EventType.TOUCH_START, this.onPageTouchStart, this, true);
    }

    onUI_Open() {
        this.rewardNode.active = false;
        this.initData();
        if (!this.isTaskTargetsInitialized) {
            this.initTaskTargets();
            this.isTaskTargetsInitialized = true;
        }
    }

    /**初始化每日任务列表 */
    initData() {
        const content = this.scrol.content;
        if (!content) return;

        const dailyTaskGroups = taskConfig.getTaskGroupsByType(0);
        ccTools.destroyAllChild(content);
        dailyTaskGroups.forEach(([task]) => {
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

    /**初始化每日任务目标奖励 */
    private initTaskTargets() {
        const dailyTargets = taskTargetConfig.getDataByType(0);
        const barWidth = this.targetBar.node.getComponent(UITransform).width;
        const spacing = barWidth / Math.max(1, dailyTargets.length);
        ccTools.destroyAllChild(this.listNode);
        dailyTargets.forEach((target, index) => {
            const item = instantiate(this.taskRewardItem);
            const numLab = item.getChildByName('numLab')?.getComponent(Label);
            if (numLab) numLab.string = String(target.target);
            item.setPosition((index + 1) * spacing, item.position.y, item.position.z);
            this.listNode.addChild(item);
            item.addComponent(zoomButton).onClick = () => this.showTargetRewards(item, target.reward);
        });
    }

    /**显示每日任务目标的奖励物品 */
    private showTargetRewards(targetItem: Node, reward: string) {
        this.rewardNode.active = false;
        ccTools.destroyAllChild(this.rewardNode);
        if (!reward?.trim()) return;

        let rewards: number[][];
        try {
            rewards = JSON.parse(reward);
        } catch {
            console.warn('任务目标奖励格式错误', reward);
            return;
        }
        if (!Array.isArray(rewards)) return;

        const parentTransform = this.rewardNode.parent.getComponent(UITransform);
        const position = parentTransform.convertToNodeSpaceAR(targetItem.worldPosition);
        this.rewardNode.setPosition(position.x, position.y + 100, position.z);
        this.rewardNode.active = true;
        for (const data of rewards) {
            if (!Array.isArray(data) || !Number.isInteger(data[0]) || !Number.isFinite(data[1])) continue;
            const item = instantiate(this.rewardItem);
            this.rewardNode.addChild(item);
            item.getComponent(rewardItem).initData(data);
        }
        this.rewardNode.getComponent(Layout)?.updateLayout();
    }

    bindBtn() {
        this.closeBtn.addComponent(zoomButton).onClick = this.clickCloseBtn.bind(this);
    }

    ///
    ///点击事件
    ///

    /**点击奖励面板外时隐藏奖励 */
    private onPageTouchStart(event: EventTouch) {
        if (!this.rewardNode.active) return;

        const bounds = this.rewardNode.getComponent(UITransform).getBoundingBoxToWorld();
        if (!bounds.contains(event.getUILocation())) {
            this.rewardNode.active = false;
        }
    }

    /**点击关闭 */
    clickCloseBtn() {
        this.onClose();
    }

    onClose() {
        uiMgr.closePage(UIPath.UITask);
    }
}


