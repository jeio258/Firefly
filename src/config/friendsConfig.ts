import type { FriendLink, FriendsPageConfig } from "../types/friendsConfig";
import friendsData from "./friends.json";

// 友链数据统一存于 friends.json：后台「友链管理」审核通过后直接写入该文件，
// 构建时由本文件转成类型安全的导出。请勿在代码里另建一份列表，否则会与后台写入的结果分叉。
// 页面下方的自定义说明写在 src/content/spec/friends.mdx。

/** 友链页面配置 */
export const friendsPageConfig: FriendsPageConfig = friendsData.page;

/** 全部友链（含未启用项） */
export const friendsConfig: FriendLink[] = friendsData.links as FriendLink[];

/**
 * 启用并按权重排序的友链；randomizeSort 开启时忽略权重并在构建期打乱一次。
 * filter 已产生新数组，此处的 sort 不会改动 friendsConfig。
 */
export const getEnabledFriends = (): FriendLink[] => {
	const list = friendsConfig.filter((friend) => friend.enabled);
	if (friendsPageConfig.randomizeSort) {
		return list.sort(() => Math.random() - 0.5);
	}
	return list.sort((a, b) => b.weight - a.weight);
};
