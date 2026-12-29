import { _decorator, EventTouch, instantiate, Label, Layout, Node, Prefab, ScrollView, Sprite, UITransform } from 'cc';
import { UIBase } from './UIBase';
import { UIPath } from '../manager/pathConfig';
import { uiMgr } from '../manager/UIManager';
import { zoomButton } from '../extention/zoomButton';
import { ccTools } from '../extention/generalTools';
import { JsonTaskData, taskConfig } from '../json/jsonTask';
import { taskTypeConfig } from '../json/jsonTaskType';
import { JsonTaskTargetData, taskTargetConfig } from '../json/jsonTaskTarget';
import { rewardItem } from '../controller/rewardItem';
import { dailyActivityItemId, dailyTaskMgr } from '../manager/dailyTaskManager';
import { ccStorageTools } from '../extention/storageTools';
import { ccTimeTools } from '../extention/timeTools';
import { pData } from '../manager/playerData';
import { videoMgr } from '../manager/videoManager';
import { MonetaryType } from '../manager/configData';
const { ccclass, property } = _decorator;
/**任务广告领取的展示和播放共用同一个广告场景 */
const taskRewardAdScene = 68;

interface DailyTaskItem {
    node: Node;
    /**同一任务类型的全部档位，按任务表顺序保存 */
    tasks: JsonTaskData[];
    /**当前展示的档位 */
    task: JsonTaskData;
    descLab: Label;
    numLab: Label;
    bar: UITransform;
    barMaxWidth: number;
    btnNode: Node;
    rewardLayout: Node;
}

interface TaskRewardClaim {
    id: number;
    rewards: number[][];
}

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

    private dailyTaskItems: DailyTaskItem[] = [];
    private dailyTasks: JsonTaskData[] = [];
    private taskOrder = new Map<number, number>();
    private dailyTargets: JsonTaskTargetData[] = [];
    private isWatchingAd = false;
    private isAdRewardShown = false;
    private targetBarTransform: UITransform;
    private targetBarMaxWidth: number;

    onLoad() {
        this.targetBarTransform = this.targetBar.node.getComponent(UITransform);
        this.targetBarMaxWidth = this.targetBarTransform.width;
        this.bindBtn();
        this.node.on(Node.EventType.TOUCH_START, this.onPageTouchStart, this, true);
    }

    onDestroy() {
        this.node.off(Node.EventType.TOUCH_START, this.onPageTouchStart, this, true);
    }

    onUI_Open() {
        this.rewardNode.active = false;
        this.isAdRewardShown = false;
        this.initData();
        this.initTaskTargets();
        this.refreshProgress();
        this.schedule(this.refreshProgress, 1);
    }

    onUI_Close() {
        this.unschedule(this.refreshProgress);
    }

    /**初始化每日任务列表 */
    initData() {
        const content = this.scrol.content;
        if (!content) return;

        this.dailyTaskItems = [];
        this.dailyTasks = taskConfig.getAllData().filter(task => task.type === 0);
        this.taskOrder = new Map(this.dailyTasks.map((task, index) => [task.id, index]));
        ccTools.destroyAllChild(content);
        taskConfig.getTaskGroupsByType(0).forEach(tasks => {
            const item = instantiate(this.taskItem);
            const bar = item.getChildByName('barBg').getChildByName('bar').getComponent(UITransform);
            const row: DailyTaskItem = {
                node: item,
                tasks,
                task: null,
                descLab: item.getChildByName('descLab').getComponent(Label),
                numLab: item.getChildByName('numLab').getComponent(Label),
                bar,
                barMaxWidth: bar.width,
                btnNode: item.getChildByName('btnNode'),
                rewardLayout: item.getChildByName('rewardLayout'),
            };
            row.btnNode.children[0].addComponent(zoomButton).onClick = () => this.clickAdReward(row);
            row.btnNode.children[1].addComponent(zoomButton).onClick = () => this.clickTaskRewards(row.btnNode.children[1]);
            this.dailyTaskItems.push(row);
            content.addChild(item);
        });
        content.getComponent(Layout)?.updateLayout();
        this.scrol.scrollToTop(0);
    }

    /**按活跃度目标从低到高排列奖励节点，并等分进度条 */
    private initTaskTargets() {
        this.dailyTargets = taskTargetConfig.getDataByType(0).sort((left, right) => left.target - right.target);
        const spacing = this.targetBarMaxWidth / Math.max(1, this.dailyTargets.length);
        ccTools.destroyAllChild(this.listNode);
        this.dailyTargets.forEach((target, index) => {
            const item = instantiate(this.taskRewardItem);
            const numLab = item.getChildByName('numLab')?.getComponent(Label);
            if (numLab) numLab.string = String(target.target);
            item.setPosition((index + 1) * spacing, item.position.y, item.position.z);
            this.listNode.addChild(item);
            item.addComponent(zoomButton).onClick = () => this.clickTargetReward(item, target);
        });
    }

    /**刷新任务进度、按钮状态、列表顺序和活跃度目标 */
    private refreshProgress() {
        const taskRows: { row: DailyTaskItem; priority: number }[] = [];
        let hasAdReward = false;
        for (const row of this.dailyTaskItems) {
            // 优先展示第一个未领取档位，全部领取后保留最后一档。
            const task = row.tasks.find(task => !dailyTaskMgr.isClaimed(task.id)) ?? row.tasks[row.tasks.length - 1];
            if (row.task !== task) {
                row.task = task;
                const desc = taskTypeConfig.getDataByType(task.taskType)?.desc ?? '';
                row.descLab.string = ccTools.formatPlaceholders(desc, task.value);
                this.showRewards(row.rewardLayout, this.getRewards(task.reward));
            }
            const goal = dailyTaskMgr.getTaskGoal(task);
            const isClaimed = dailyTaskMgr.isClaimed(task.id);
            const progress = isClaimed ? goal : Math.min(dailyTaskMgr.getProgress(task.taskType), goal);
            row.numLab.string = `${progress}/${goal}`;
            row.bar.width = row.barMaxWidth * (progress / goal);
            // 按预制体子节点索引切换，0 广告领取、1 普通领取、2 已领取。
            const buttonIndex = isClaimed ? 2 : progress >= goal ? 1 : 0;
            ccTools.showChildByIdx(row.btnNode, buttonIndex);
            row.node.getChildByName('mask').active = isClaimed;
            if (buttonIndex === 0) hasAdReward = true;
            taskRows.push({ row, priority: buttonIndex === 2 ? 2 : 1 - buttonIndex });
        }
        // 可领取排在最前，其次是未完成，最后是已领取。同状态按当前档位的表格行排序。
        taskRows.sort((left, right) => left.priority - right.priority ||
            this.taskOrder.get(left.row.task.id) - this.taskOrder.get(right.row.task.id));
        let isOrderChanged = false;
        taskRows.forEach(({ row }, index) => {
            if (row.node.getSiblingIndex() === index) return;
            row.node.setSiblingIndex(index);
            isOrderChanged = true;
        });
        if (isOrderChanged) this.scrol.content.getComponent(Layout)?.updateLayout();
        // 广告领取入口从无到有时上报一次，打开页面时重新记录。
        if (hasAdReward && !this.isAdRewardShown) videoMgr.SDKAdShow(taskRewardAdScene);
        this.isAdRewardShown = hasAdReward;

        const activity = dailyTaskMgr.getPropNum(dailyActivityItemId);
        let previousTarget = 0;
        let progress = 0;
        // 每档占等宽的一段，段内按相邻活跃度目标的差值计算填充比例。
        this.dailyTargets.forEach((target, index) => {
            const item = this.listNode.children[index];
            const isClaimed = dailyTaskMgr.isClaimed(target.id, true);
            const isReached = activity >= target.target;
            item.getChildByName('normal').active = !isClaimed;
            item.getChildByName('get').active = !isClaimed && isReached;
            item.getChildByName('finish').active = isClaimed;
            if (isReached) {
                progress = index + 1;
            } else if (activity > previousTarget) {
                progress = index + (activity - previousTarget) / (target.target - previousTarget);
            }
            previousTarget = target.target;
        });
        this.targetBarTransform.width = this.dailyTargets.length
            ? this.targetBarMaxWidth * (progress / this.dailyTargets.length)
            : 0;
    }

    /**按物品 ID 合并奖励后统一发放，并逐档写入领取记录 */
    private grantRewards(claims: TaskRewardClaim[], isTarget = false): number[][] {
        if (!claims.length) return [];
        const totals = new Map<number, number>();
        for (const { rewards } of claims) {
            for (const [itemId, num] of rewards) {
                totals.set(itemId, (totals.get(itemId) ?? 0) + num);
            }
        }
        const rewardData = Array.from(totals);
        ccStorageTools.batch(() => {
            pData.applyRewards(rewardData);
            for (const { id } of claims) {
                dailyTaskMgr.markClaimed(id, isTarget);
            }
        });
        return rewardData;
    }

    private grantTaskRewards(claims: TaskRewardClaim[], source: Node) {
        const rewards = this.grantRewards(claims);
        if (!rewards.length || !this.isValid || !this.node.activeInHierarchy) return;
        for (const [itemId, num] of rewards) {
            if (itemId === 200001) {
                uiMgr.playMoneyAnim(source, num, MonetaryType.silver, undefined, true);
            } else if (itemId === 200002) {
                uiMgr.playMoneyAnim(source, num, MonetaryType.gold, undefined, true);
            }
        }
        this.refreshProgress();
    }

    /**显示每日任务目标的奖励物品 */
    private showTargetRewards(targetItem: Node, rewards: number[][]) {
        const parentTransform = this.rewardNode.parent.getComponent(UITransform);
        const position = parentTransform.convertToNodeSpaceAR(targetItem.worldPosition);
        this.rewardNode.setPosition(position.x, position.y + 80, position.z);
        this.rewardNode.active = true;
        const layout = this.rewardNode.getChildByName('layout');
        this.showRewards(layout, rewards);
        const tips = this.rewardNode.getChildByName('tips').getComponent(UITransform);
        tips.width = layout.getComponent(UITransform).width * layout.scale.x + 15;
    }

    /**解析表格奖励，格式为 [[物品ID, 数量], ...] */
    private getRewards(reward: string): number[][] {
        try {
            const rewards = JSON.parse(reward);
            if (Array.isArray(rewards) && rewards.every(data => Array.isArray(data) &&
                Number.isInteger(data[0]) && Number.isFinite(data[1]) && data[1] > 0)) {
                return rewards;
            }
        } catch {
        }
        console.warn('任务奖励格式错误', reward);
        return [];
    }

    private showRewards(parent: Node, rewards: number[][]) {
        ccTools.destroyAllChild(parent);
        for (const data of rewards) {
            const item = instantiate(this.rewardItem);
            parent.addChild(item);
            item.getComponent(rewardItem).initData(data);
        }
        parent.getComponent(Layout)?.updateLayout();
    }

    bindBtn() {
        this.closeBtn.addComponent(zoomButton).onClick = this.clickCloseBtn.bind(this);
    }

    ///
    ///点击事件
    ///

    /**一次领取所有已达标且未领取的任务档位 */
    private clickTaskRewards(source: Node) {
        if (this.isWatchingAd) return;
        const claims: TaskRewardClaim[] = [];
        for (const task of this.dailyTasks) {
            if (!dailyTaskMgr.canClaimTask(task)) continue;
            const rewards = this.getRewards(task.reward);
            if (rewards.length) claims.push({ id: task.id, rewards });
        }
        this.grantTaskRewards(claims, source);
    }

    /**观看广告后领取当前未完成档位的奖励 */
    private clickAdReward(row: DailyTaskItem) {
        const task = row.task;
        if (this.isWatchingAd || dailyTaskMgr.isClaimed(task.id)) return;
        // 跨天后当前显示档位可能过期，先刷新列表。
        if (row.tasks.find(task => !dailyTaskMgr.isClaimed(task.id)) !== task) {
            this.refreshProgress();
            return;
        }
        if (dailyTaskMgr.canClaimTask(task)) {
            this.clickTaskRewards(row.btnNode.children[0]);
            return;
        }
        const rewards = this.getRewards(task.reward);
        if (!rewards.length) return;
        const day = ccTimeTools.getCurrentTime();
        this.isWatchingAd = true;
        videoMgr.watchVideo(taskRewardAdScene, () => {
            this.isWatchingAd = false;
            // 广告结束时校验日期，避免把前一天的奖励发到今天。
            if (day !== ccTimeTools.getCurrentTime() || dailyTaskMgr.isClaimed(task.id)) return;
            this.grantTaskRewards([{ id: task.id, rewards }], row.btnNode.children[0]);
        }, () => {
            this.isWatchingAd = false;
        });
    }

    /**点击可领取档位时领取全部达标奖励，其余状态显示奖励预览 */
    private clickTargetReward(item: Node, target: JsonTaskTargetData) {
        if (dailyTaskMgr.canClaimTarget(target)) {
            const claims: TaskRewardClaim[] = [];
            for (const dailyTarget of this.dailyTargets) {
                if (!dailyTaskMgr.canClaimTarget(dailyTarget)) continue;
                const rewards = this.getRewards(dailyTarget.reward);
                if (rewards.length) claims.push({ id: dailyTarget.id, rewards });
            }
            const rewardData = this.grantRewards(claims, true);
            if (!rewardData.length) return;
            this.rewardNode.active = false;
            this.refreshProgress();
            void uiMgr.openPage(UIPath.UIReward, { rewardData, rewardsApplied: true }).catch(error => {
                console.error('打开任务进度奖励弹窗失败', error);
                uiMgr.showTips('领取成功');
            });
            return;
        }
        const rewards = this.getRewards(target.reward);
        if (rewards.length) this.showTargetRewards(item, rewards);
    }

    /**点击奖励面板外时隐藏奖励 */
    private onPageTouchStart(event: EventTouch) {
        if (!this.rewardNode.active) return;

        const bounds = this.rewardNode.getChildByName('tips').getComponent(UITransform).getBoundingBoxToWorld();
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


